import { get } from "node:https";
import { describe, expect, it, vi } from "vitest";
import {
  createGitHubDocsAdapter,
  createMarkdownAdapter,
  repoKey,
} from "./context-index/adapters";
import { chunkDocument } from "./context-index/documents";
import {
  mockGitHubDocs,
  mockMarkdown,
  mockMarkdownUrl,
} from "./context-index/mock";
import { isPublicAddress, publicFetch } from "./context-index/public-fetch";
import { scheduleContextIndexing } from "./context-index/schedule";

vi.mock("node:https", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:https")>();
  return { ...actual, get: vi.fn(actual.get) };
});

describe("GitHub docs adapter", () => {
  it("reads repository URLs only from github.com", () => {
    expect(repoKey("https://github.com/Acme/App.git")).toBe("acme/app");
    expect(repoKey("https://github.com/acme/app/tree/main")).toBe("acme/app");
    expect(repoKey("https://gitlab.com/acme/app")).toBeNull();
    expect(repoKey("https://github.com/acme")).toBeNull();
  });

  it("decodes the README and docs folder", async () => {
    const adapter = createGitHubDocsAdapter(mockGitHubDocs);
    const documents = await adapter.listDocs(
      "northstar-health/clinical-intake",
    );
    expect(documents.map(({ sourceId }) => sourceId)).toEqual([
      "northstar-health/clinical-intake:README.md",
      "northstar-health/clinical-intake:docs/architecture.md",
    ]);
    expect(documents[1].text).toContain("AWS PrivateLink");
    await expect(adapter.listDocs("acme/private")).rejects.toThrow("not found");
  });

  it("returns nothing for a repository that has no docs left", async () => {
    const adapter = createGitHubDocsAdapter(() => ({
      fetch: async (input) =>
        String(input).endsWith("/repos/acme/app")
          ? Response.json({ full_name: "acme/app" })
          : new Response("", { status: 404 }),
      token: "",
    }));
    expect(await adapter.listDocs("acme/app")).toEqual([]);
  });

  it("sends the Contents API headers and surfaces rate limits", async () => {
    const api = vi.fn(async () => new Response("", { status: 403 }));
    const adapter = createGitHubDocsAdapter(() => ({ fetch: api, token: "" }));
    await expect(adapter.listDocs("acme/app")).rejects.toThrow("403");
    expect(api).toHaveBeenCalledWith(
      "https://api.github.com/repos/acme/app/readme",
      expect.objectContaining({
        headers: {
          Accept: "application/vnd.github+json",
          "X-GitHub-Api-Version": "2022-11-28",
          "User-Agent": "rigour",
        },
      }),
    );
  });
});

describe("Markdown sources", () => {
  it("serves only fixtures in mock mode and refuses web pages", async () => {
    const adapter = createMarkdownAdapter(mockMarkdown);
    expect(await adapter.getDocument(mockMarkdownUrl)).toMatchObject({
      title: "Northstar runbook",
    });
    await expect(
      adapter.getDocument("https://example.com/a.md"),
    ).rejects.toThrow("fixtures");
    const html = createMarkdownAdapter(() => ({
      fetch: async () =>
        new Response("<html>", { headers: { "content-type": "text/html" } }),
      token: "",
    }));
    await expect(html.getDocument("https://example.com")).rejects.toThrow(
      "web page",
    );
  });

  it("refuses non-public and non-HTTPS addresses", async () => {
    for (const address of [
      "127.0.0.1",
      "10.1.2.3",
      "169.254.169.254",
      "192.168.0.1",
      "::1",
      "::ffff:127.0.0.1",
      "fd00::1",
      "fe80::1",
    ])
      expect(isPublicAddress(address), address).toBe(false);
    expect(isPublicAddress("93.184.216.34")).toBe(true);
    expect(isPublicAddress("2606:4700::1111")).toBe(true);
    for (const url of [
      "http://example.com",
      "https://127.0.0.1/a.md",
      "https://[::1]/a.md",
      "https://localhost/a.md",
    ])
      await expect(publicFetch(url), url).rejects.toThrow("public address");
  });

  it("rejects an invalid redirect target", async () => {
    vi.mocked(get).mockImplementationOnce(((...args: unknown[]) => {
      const respond = args[2] as (response: object) => void;
      queueMicrotask(() =>
        respond({
          statusCode: 302,
          headers: { location: "https://[" },
          destroy: () => {},
        }),
      );
      return { on: () => {} };
    }) as unknown as typeof get);
    await expect(publicFetch("https://example.com/a.md")).rejects.toThrow(
      "Invalid redirect",
    );
  });

  it("keeps the end of a document at the size limit", () => {
    const chunks = chunkDocument({
      sourceId: "a",
      sourceUrl: "a",
      title: "Guide",
      text: `${"word ".repeat(200_000)}\n\nlast section`,
    });
    expect(chunks.at(-1)).toContain("last section");
  });

  it("chunks long documents and repeats the title", () => {
    const chunks = chunkDocument({
      sourceId: "a",
      sourceUrl: "a",
      title: "Guide",
      text: `# One\n\n${"a".repeat(1400)}\n\n# Two\n\n${"b".repeat(4000)}`,
    });
    expect(chunks.length).toBeGreaterThan(3);
    for (const chunk of chunks) {
      expect(chunk.startsWith("Guide\n\n")).toBe(true);
      expect(chunk.length).toBeLessThan(1600);
    }
  });
});

it("keeps long schedule intervals within Node's timer limit", () => {
  const spy = vi.spyOn(globalThis, "setInterval");
  clearInterval(scheduleContextIndexing(30 * 24 * 60));
  expect(spy).toHaveBeenLastCalledWith(expect.any(Function), 2 ** 31 - 1);
  spy.mockRestore();
});
