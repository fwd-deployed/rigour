import type { Transport } from "../integration-adapter";
import type { GitHubContent } from "./adapters";

export const mockRepoUrl =
  "https://github.com/northstar-health/clinical-intake";
export const mockMarkdownUrl = "https://docs.northstar.example/runbook.md";

const files: Record<string, string> = {
  "README.md":
    "# Clinical intake\n\nTriage service deployed in the Northstar VPC.\n\n## Authentication\n\nOperators sign in through Okta SAML.\n",
  "docs/architecture.md":
    "# Architecture\n\nIntake events flow from Snowflake over AWS PrivateLink into the triage queue.\n",
};

const markdown: Record<string, string> = {
  [mockMarkdownUrl]:
    "# Northstar runbook\n\n## Escalation\n\nPage the on-call FDE when the eval harness reports a safety regression.\n",
};

function item(path: string, content?: string): GitHubContent {
  const name = path.split("/").at(-1)!;
  return {
    type: "file",
    name,
    path,
    size: files[path].length,
    html_url: `${mockRepoUrl}/blob/main/${path}`,
    ...(content !== undefined && {
      encoding: "base64",
      content: Buffer.from(content).toString("base64"),
    }),
  };
}

// Only the fixtures exist, so mock mode never invents content for real sources.
export const mockGitHubDocs: Transport = () => ({
  token: "ghp_mock",
  fetch: async (input) => {
    const prefix = "/repos/northstar-health/clinical-intake/";
    const { pathname } = new URL(String(input));
    const path = pathname.startsWith(prefix)
      ? pathname.slice(prefix.length)
      : "";
    if (path === "readme")
      return Response.json(item("README.md", files["README.md"]));
    if (path === "contents/docs")
      return Response.json([item("docs/architecture.md")]);
    const file = path.replace(/^contents\//, "");
    return Object.hasOwn(files, file)
      ? Response.json(item(file, files[file]))
      : Response.json({ message: "Not Found" }, { status: 404 });
  },
});

export const mockMarkdown: Transport = () => ({
  token: "",
  fetch: async (input) => {
    const url = String(input);
    if (!Object.hasOwn(markdown, url))
      throw new Error("Mock mode only serves the built-in fixtures.");
    return new Response(markdown[url], {
      headers: { "content-type": "text/markdown" },
    });
  },
});
