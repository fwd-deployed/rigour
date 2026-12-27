import {
  type IntegrationAdapter,
  readJson,
  type Transport,
} from "../integration-adapter";

export type SourceDocument = {
  sourceId: string;
  sourceUrl: string;
  title: string;
  text: string;
};

export interface GitHubDocsAdapter extends IntegrationAdapter<"github"> {
  listDocs(repo: string): Promise<SourceDocument[]>;
}

export interface MarkdownAdapter extends IntegrationAdapter<"markdown"> {
  getDocument(url: string): Promise<SourceDocument>;
}

/** The fields of a GitHub Contents API item that Rigour reads. */
export type GitHubContent = {
  type: "file" | "dir" | "symlink" | "submodule";
  name: string;
  path: string;
  size: number;
  html_url: string;
  encoding?: string;
  content?: string;
};

const maxFiles = 50;
const maxDepth = 3;
export const maxDocumentBytes = 1024 * 1024;

/** `owner/repo`, lowercased, for a github.com repository or a page within it. */
export function repoKey(value: string) {
  const url = URL.parse(value);
  if (url?.hostname !== "github.com") return null;
  const [, owner, name] = url.pathname.split("/");
  const repo = name?.replace(/\.git$/, "");
  return [owner, repo].every(
    (part) => part && /^[\w.-]+$/.test(part) && !/^\.+$/.test(part),
  )
    ? `${owner}/${repo}`.toLowerCase()
    : null;
}

export function createGitHubDocsAdapter(
  transport: Transport,
): GitHubDocsAdapter {
  async function get(path: string) {
    const url = `https://api.github.com/repos/${path}`;
    const { fetch, token } = transport(url);
    const response = await fetch(url, {
      headers: {
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "rigour",
        ...(token && { Authorization: `Bearer ${token}` }),
      },
      signal: AbortSignal.timeout(10_000),
    });
    return response.status === 404 ? null : readJson(response);
  }

  function document(repo: string, file: GitHubContent): SourceDocument[] {
    // Files over 1 MB come back with `encoding: "none"`.
    if (file.encoding !== "base64" || !file.content) return [];
    return [
      {
        sourceId: `${repo}:${file.path}`,
        sourceUrl: file.html_url,
        title: `${repo} ${file.path}`,
        text: Buffer.from(file.content, "base64").toString("utf8"),
      },
    ];
  }

  async function listFiles(repo: string, path: string, depth: number) {
    const items: GitHubContent[] | null = await get(
      `${repo}/contents/${path.split("/").map(encodeURIComponent).join("/")}`,
    );
    const files: GitHubContent[] = [];
    for (const item of Array.isArray(items) ? items : []) {
      if (files.length >= maxFiles) break;
      if (item.type === "dir" && depth < maxDepth)
        files.push(...(await listFiles(repo, item.path, depth + 1)));
      else if (
        item.type === "file" &&
        /\.(md|mdx|markdown)$/i.test(item.name) &&
        item.size <= maxDocumentBytes
      )
        files.push(item);
    }
    return files.slice(0, maxFiles);
  }

  return {
    provider: "github",
    async listDocs(repo) {
      const readme: GitHubContent | null = await get(`${repo}/readme`);
      const documents = readme ? document(repo, readme) : [];
      for (const { path } of await listFiles(repo, "docs", 1)) {
        if (path === readme?.path) continue;
        const file: GitHubContent | null = await get(
          `${repo}/contents/${path.split("/").map(encodeURIComponent).join("/")}`,
        );
        if (file) documents.push(...document(repo, file));
      }
      // An existing repository with nothing to index clears its old copy.
      if (!documents.length && !(await get(repo)))
        throw new Error("Repository not found.");
      return documents;
    },
  };
}

export function createMarkdownAdapter(transport: Transport): MarkdownAdapter {
  return {
    provider: "markdown",
    async getDocument(url) {
      const response = await transport(url).fetch(url);
      if (!response.ok) throw new Error(`Request failed (${response.status}).`);
      if (response.headers.get("content-type")?.includes("text/html"))
        throw new Error("That URL returns a web page. Use the raw Markdown.");
      const text = await response.text();
      return {
        sourceId: url,
        sourceUrl: url,
        title: text.match(/^#\s+(.+)$/m)?.[1] ?? url,
        text,
      };
    },
  };
}
