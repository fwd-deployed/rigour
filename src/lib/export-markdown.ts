import { fromMarkdown } from "mdast-util-from-markdown";
import { accountLinkOut } from "./accounts";

function escapeMarkdownText(value: string) {
  return value
    .replace(/\s+/g, " ")
    .replace(/[&<>]/g, (character) =>
      character === "&" ? "&amp;" : character === "<" ? "&lt;" : "&gt;",
    )
    .replace(/[\\`*_\[\]#~|!]/g, "\\$&");
}

export function markdownText(value: string) {
  return escapeMarkdownText(value).trim();
}

type MarkdownRoot = ReturnType<typeof fromMarkdown>;
type MarkdownNode = MarkdownRoot | MarkdownRoot["children"][number];

function* markdownNodes(node: MarkdownNode): Generator<MarkdownNode> {
  yield node;
  if ("children" in node) {
    for (const child of node.children) yield* markdownNodes(child);
  }
}

export function markdownLink(label: string, url: string) {
  const destination = url
    .replace(/&/g, "&amp;")
    .replace(/\\/g, "\\\\")
    .replace(/[<>]/g, (char) => encodeURIComponent(char));
  return `[${markdownText(label)}](<${destination}>)`;
}

export function markdownDescription(description: string) {
  const nodes = [...markdownNodes(fromMarkdown(description))];
  const definitions = new Map<string, string>();
  for (const node of nodes) {
    if (node.type === "definition" && !definitions.has(node.identifier)) {
      definitions.set(node.identifier, node.url);
    }
  }
  const parts: string[] = [];
  let cursor = 0;
  for (const node of nodes) {
    if (node.type !== "link" && node.type !== "linkReference") continue;
    const rawUrl =
      node.type === "link" ? node.url : definitions.get(node.identifier);
    const url = accountLinkOut(rawUrl ?? null);
    const start = node.position?.start.offset;
    const end = node.position?.end.offset;
    if (!url || start === undefined || end === undefined || start < cursor)
      continue;
    const label = [...markdownNodes(node)]
      .map((child) =>
        child.type === "text" || child.type === "inlineCode"
          ? child.value
          : child.type === "image" || child.type === "imageReference"
            ? child.alt
            : child.type === "break"
              ? " "
              : "",
      )
      .join("");
    parts.push(
      escapeMarkdownText(description.slice(cursor, start)),
      markdownLink(label || url, url),
    );
    cursor = end;
  }
  parts.push(escapeMarkdownText(description.slice(cursor)));
  return parts.join("").trim();
}
