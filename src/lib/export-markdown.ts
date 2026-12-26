import { fromMarkdown } from "mdast-util-from-markdown";
import { toMarkdown } from "mdast-util-to-markdown";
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

function referenceUrls(nodes: Iterable<MarkdownNode>) {
  const definitions = new Map<string, string>();
  for (const node of nodes) {
    if (node.type === "definition" && !definitions.has(node.identifier)) {
      definitions.set(node.identifier, node.url);
    }
  }
  return definitions;
}

function linkLabel(node: MarkdownNode) {
  return [...markdownNodes(node)]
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
}

export function markdownDescription(description: string) {
  const nodes = [...markdownNodes(fromMarkdown(description))];
  const definitions = referenceUrls(nodes);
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
    parts.push(
      escapeMarkdownText(description.slice(cursor, start)),
      markdownLink(linkLabel(node) || url, url),
    );
    cursor = end;
  }
  parts.push(escapeMarkdownText(description.slice(cursor)));
  return parts.join("").trim();
}

export function markdownNote(note: string) {
  const tree = fromMarkdown(note);
  const definitions = referenceUrls(markdownNodes(tree));

  return toMarkdown(tree, {
    fences: true,
    handlers: {
      link: safeLink,
      linkReference: safeLink,
      definition: () => "",
      image: () => "",
      imageReference: () => "",
      html: (node) => (node.type === "html" ? markdownText(node.value) : ""),
    },
  }).trimEnd();

  function safeLink(node: MarkdownNode) {
    if (node.type !== "link" && node.type !== "linkReference") return "";
    const rawUrl =
      node.type === "link" ? node.url : definitions.get(node.identifier);
    const url = accountLinkOut(rawUrl ?? null);
    if (!url) {
      return markdownText(
        note.slice(node.position?.start.offset, node.position?.end.offset),
      );
    }
    return markdownLink(linkLabel(node) || url, url);
  }
}
