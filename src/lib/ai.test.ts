import { afterEach, describe, expect, it, vi } from "vitest";
import * as databaseModule from "@/db";
import { aiConfig } from "./ai/config";
import { embeddingIdentity, embedTexts } from "./ai/embeddings";
import {
  AiQuotaError,
  AiSecurityError,
  assertAllowedAiUrl,
  baseUrl,
  officialEndpoints,
} from "./ai/http";
import { complete } from "./ai/llm";
import { registerExtensions, resetExtensions } from "./extensions/registry";
import type { AiUsage } from "./extensions/types";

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
    "RIGOUR_DEPLOYMENT_MODE",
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
  resetExtensions();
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

  it("blocks arbitrary URLs and redirects in hosted mode (SSRF guard)", async () => {
    stub({
      RIGOUR_DEPLOYMENT_MODE: "hosted",
      LLM_PROVIDER: "openai",
      OPENAI_API_KEY: "o-key",
    });

    for (const bad of [
      "http://169.254.169.254/latest/meta-data",
      "http://127.0.0.1:11434/api/chat",
      "https://evil.example/v1/chat/completions",
      "https://api.openai.com.evil.com/v1/chat/completions",
      "http://api.openai.com/v1/chat/completions",
      "https://api.openai.com:8443/v1/chat/completions",
      "https://user:pass@api.openai.com/v1/chat/completions",
      "file:///etc/passwd",
    ]) {
      expect(() => assertAllowedAiUrl(bad)).toThrow(AiSecurityError);
    }

    expect(() =>
      baseUrl("https://attacker.example/v1", officialEndpoints.openai),
    ).toThrow(AiSecurityError);
    expect(baseUrl(officialEndpoints.openai, officialEndpoints.openai)).toBe(
      officialEndpoints.openai,
    );

    // Dispatch with an overridden custom baseUrl must be rejected before fetch.
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const config = { ...(await aiConfig()), openaiKey: () => "o-key" };
    await expect(
      complete(
        {
          ...config,
          llm: {
            ...config.llm,
            baseUrl: "http://169.254.169.254/latest/meta-data",
          },
        },
        prompt,
      ),
    ).rejects.toThrow(AiSecurityError);
    expect(fetchSpy).not.toHaveBeenCalled();

    // Official hosted requests disable redirects to prevent SSRF via 30x.
    const okFetch = vi.fn(async () =>
      Response.json({ choices: [{ message: { content: "Safe." } }] }),
    );
    vi.stubGlobal("fetch", okFetch);
    expect(await complete(config, prompt)).toBe("Safe.");
    const [, init] = okFetch.mock.lastCall as unknown as [string, RequestInit];
    expect(init.redirect).toBe("error");
  });

  it("wires AiProviderExtension resolveConfig, authorize, and recordUsage for LLM and embeddings", async () => {
    stub({
      RIGOUR_DEPLOYMENT_MODE: "hosted",
      LLM_PROVIDER: "openai",
      EMBEDDINGS_PROVIDER: "openai",
    });

    const recorded: Array<{ workspaceId: string; usage: AiUsage }> = [];
    let allow = true;

    registerExtensions({
      ai: {
        async resolveConfig(_workspaceId, config) {
          return {
            ...config,
            mode: "managed",
            llm: {
              provider: "anthropic",
              model: "claude-sonnet-4-5",
              baseUrl: undefined,
            },
            embeddings: {
              provider: "openai",
              model: "text-embedding-3-small",
              baseUrl: undefined,
            },
            anthropicKey: () => "managed-anthropic-key",
            openaiKey: () => "managed-openai-key",
            embeddingsKey: () => "managed-openai-key",
          };
        },
        async authorize() {
          return allow
            ? { allowed: true }
            : { allowed: false, reason: "Workspace AI quota exceeded." };
        },
        async recordUsage(workspaceId, usage) {
          recorded.push({ workspaceId, usage });
        },
      },
    });

    const llmSent = respond({
      content: [{ type: "text", text: "Managed reply." }],
      usage: { input_tokens: 42, output_tokens: 17 },
    });
    expect(await complete(await aiConfig(), prompt)).toBe("Managed reply.");
    expect(llmSent()).toMatchObject({
      url: "https://api.anthropic.com/v1/messages",
      headers: { "x-api-key": "managed-anthropic-key" },
    });

    const embedSent = respond({
      data: [{ index: 0, embedding: [1, 2] }],
      usage: { prompt_tokens: 9 },
    });
    const embedded = await embedTexts(["hello"]);
    expect(embedded.model).toBe("openai:text-embedding-3-small");
    expect(embedded.vectors[0]?.slice(0, 2)).toEqual([1, 2]);
    expect(embedSent()).toMatchObject({
      url: "https://api.openai.com/v1/embeddings",
      headers: { Authorization: "Bearer managed-openai-key" },
    });

    expect(recorded).toEqual([
      {
        workspaceId: "",
        usage: {
          kind: "llm",
          provider: "anthropic",
          model: "claude-sonnet-4-5",
          inputTokens: 42,
          outputTokens: 17,
        },
      },
      {
        workspaceId: "",
        usage: {
          kind: "embeddings",
          provider: "openai",
          model: "text-embedding-3-small",
          inputTokens: 9,
        },
      },
    ]);

    // When authorize denies, neither LLM nor embeddings makes a network request.
    allow = false;
    const blockedFetch = vi.fn();
    vi.stubGlobal("fetch", blockedFetch);
    await expect(complete(await aiConfig(), prompt)).rejects.toThrow(
      AiQuotaError,
    );
    expect((await embedTexts(["hello"])).vectors).toEqual([null]);
    expect(blockedFetch).not.toHaveBeenCalled();
  });
});
