import { afterEach, describe, expect, it, vi } from "vitest";
import { aiConfig } from "./ai/config";
import { embeddingIdentity, embedTexts } from "./ai/embeddings";
import { complete } from "./ai/llm";
import * as databaseModule from "@/db";

const prompt = { system: "Be brief.", user: "Hello?" };

function respond(body: object) {
  const fetch = vi.fn(async () => Response.json(body));
  vi.stubGlobal("fetch", fetch);
  return () => {
    const [url, init] = fetch.mock.lastCall as unknown as [string, RequestInit];
    return { url, headers: init.headers, body: JSON.parse(String(init.body)) };
  };
}

function stub(env: Record<string, string>) {
  // No saved workspace settings: only the environment applies.
  vi.spyOn(databaseModule, "getDb").mockReturnValue(null);
  for (const name of [
    "LLM_PROVIDER",
    "LLM_MODEL",
    "OLLAMA_BASE_URL",
    "ANTHROPIC_API_KEY",
    "OPENAI_API_KEY",
    "OPENAI_BASE_URL",
    "EMBEDDINGS_PROVIDER",
    "EMBEDDINGS_MODEL",
    "EMBEDDINGS_API_KEY",
    "EMBEDDINGS_BASE_URL",
  ])
    vi.stubEnv(name, env[name] ?? "");
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("AI providers", () => {
  it("defaults to local Ollama without any key", async () => {
    stub({});
    const sent = respond({ message: { content: " Hi. " } });
    const config = await aiConfig();
    expect(await complete(config, prompt)).toBe("Hi.");
    expect(sent()).toMatchObject({
      url: "http://127.0.0.1:11434/api/chat",
      body: { model: "llama3.2", stream: false },
    });
    expect(embeddingIdentity(config)).toBe("ollama:nomic-embed-text");

    const embedded = respond({ embeddings: [[3, 4]] });
    const { model, vectors } = await embedTexts(["text"]);
    expect(embedded()).toMatchObject({
      url: "http://127.0.0.1:11434/api/embed",
      body: { model: "nomic-embed-text", input: ["text"] },
    });
    expect(model).toBe("ollama:nomic-embed-text");
    expect(vectors[0]).toHaveLength(1536);
    expect(vectors[0]!.slice(0, 3)).toEqual([3, 4, 0]);
  });

  it("calls Anthropic with its Messages API", async () => {
    stub({ LLM_PROVIDER: "anthropic", ANTHROPIC_API_KEY: "a-key" });
    const sent = respond({ content: [{ type: "text", text: "Hi." }] });
    expect(await complete(await aiConfig(), prompt)).toBe("Hi.");
    expect(sent()).toMatchObject({
      url: "https://api.anthropic.com/v1/messages",
      headers: { "x-api-key": "a-key", "anthropic-version": "2023-06-01" },
      body: {
        system: "Be brief.",
        messages: [{ role: "user", content: "Hello?" }],
      },
    });
  });

  it("calls OpenAI for chat and embeddings", async () => {
    stub({
      LLM_PROVIDER: "openai",
      EMBEDDINGS_PROVIDER: "openai",
      OPENAI_API_KEY: "o-key",
    });
    const sent = respond({ choices: [{ message: { content: "Hi." } }] });
    expect(await complete(await aiConfig(), prompt)).toBe("Hi.");
    expect(sent()).toMatchObject({
      url: "https://api.openai.com/v1/chat/completions",
      headers: { Authorization: "Bearer o-key" },
    });
    const embedded = respond({ data: [{ index: 0, embedding: [1] }] });
    expect((await embedTexts(["text"])).model).toBe(
      "openai:text-embedding-3-small",
    );
    expect(embedded().url).toBe("https://api.openai.com/v1/embeddings");
  });

  it("keeps the OpenAI key away from a custom embeddings endpoint", async () => {
    stub({
      EMBEDDINGS_PROVIDER: "openai",
      EMBEDDINGS_BASE_URL: "https://embed.example/v1",
      OPENAI_API_KEY: "o-key",
    });
    expect(embeddingIdentity(await aiConfig())).toBeNull();
  });

  it("tells vectors from different endpoints apart", async () => {
    const identity = async (url: string) => {
      stub({
        EMBEDDINGS_PROVIDER: "openai",
        EMBEDDINGS_API_KEY: "key",
        EMBEDDINGS_BASE_URL: url,
      });
      return embeddingIdentity(await aiConfig());
    };
    const plain = "openai:text-embedding-3-small";
    expect(await identity("https://api.openai.com/v1/")).toBe(plain);
    const first = await identity("https://one.example/v1");
    expect(first).toMatch(new RegExp(`^${plain}@[0-9a-f]{8}$`));
    expect(await identity("https://two.example/v1")).not.toBe(first);
  });

  it("still selects OpenAI when only an embeddings key is set", async () => {
    stub({ EMBEDDINGS_API_KEY: "key" });
    expect((await aiConfig()).embeddings.provider).toBe("openai");
  });

  it("rejects oversized vectors and survives an unreachable server", async () => {
    stub({});
    vi.spyOn(console, "error").mockImplementation(() => {});
    respond({ embeddings: [Array(1537).fill(1)] });
    expect((await embedTexts(["text"])).vectors).toEqual([null]);
    vi.stubGlobal("fetch", async () => {
      throw new Error("ECONNREFUSED");
    });
    expect((await embedTexts(["text"])).vectors).toEqual([null]);
    await expect(complete(await aiConfig(), prompt)).rejects.toThrow();
  });
});
