import { type NextRequest, NextResponse } from "next/server";
import { isUuid } from "../accounts";
import type { Message } from "../ai/llm";
import { authenticated } from "../ai/handlers";
import { askAgent } from "./agent";
import { resolveScope } from "./records";
import { scopeTypes, type AgentScope } from "./types";

const maxMessages = 8;
const maxQuestion = 2000;
const maxReply = 8000;

const json = (body: object, status = 200) =>
  NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
const notFound = () => json({ error: "This record was not found." }, 404);

// Null when the scope is malformed; undefined for the whole workspace.
function parseScope(type: unknown, id: unknown): AgentScope | null | undefined {
  if (type === undefined && id === undefined) return undefined;
  const known = scopeTypes.find((item) => item === type);
  return known && typeof id === "string" && isUuid(id)
    ? { type: known, id }
    : null;
}

function parseMessages(input: unknown): Message[] | null {
  if (!Array.isArray(input)) return null;
  const messages: Message[] = [];
  for (const item of input.slice(-maxMessages)) {
    const { role, content } = (item ?? {}) as Record<string, unknown>;
    if (
      (role !== "user" && role !== "assistant") ||
      typeof content !== "string" ||
      !content.trim()
    )
      return null;
    if (role === "user" && content.length > maxQuestion) return null;
    messages.push({ role, content: content.trim().slice(0, maxReply) });
  }
  // Providers expect the conversation to open with the user.
  while (messages[0]?.role === "assistant") messages.shift();
  return messages.at(-1)?.role === "user" ? messages : null;
}

export function getAgentScope(request: NextRequest) {
  return authenticated(
    request,
    "viewer",
    "The agent is unavailable.",
    async () => {
      const params = request.nextUrl.searchParams;
      const scope = parseScope(
        params.get("type") ?? undefined,
        params.get("id") ?? undefined,
      );
      const resolved = scope === null ? undefined : await resolveScope(scope);
      return resolved ? json({ label: resolved.label }) : notFound();
    },
  );
}

export function postAgentMessage(request: NextRequest) {
  return authenticated(
    request,
    "viewer",
    "No answer: check that the configured AI provider is running.",
    async (body) => {
      const messages = parseMessages(body.messages);
      if (!messages)
        return json(
          { error: `Enter a message of up to ${maxQuestion} characters.` },
          400,
        );
      const { type, id } = (body.scope ?? {}) as Record<string, unknown>;
      const scope = parseScope(type, id);
      const resolved = scope === null ? undefined : await resolveScope(scope);
      return resolved ? json(await askAgent(resolved, messages)) : notFound();
    },
  );
}
