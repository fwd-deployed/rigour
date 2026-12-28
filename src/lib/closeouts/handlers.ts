import { type NextRequest, NextResponse } from "next/server";
import { withWorkspaceDb } from "@/db/workspaces";
import { isUuid } from "../accounts";
import { InvalidActivity } from "../activity-store";
import { authenticated } from "../ai/handlers";
import { InvalidAskUseCase } from "../ask-store";
import { extractCall, type Line } from "./extract";
import {
  callScope,
  findCloseout,
  reviewItem,
  ReviewError,
  saveCloseout,
} from "./store";
import { maxTranscriptLength, maxTranscriptLines } from "./transcript-parser";

const json = (body: object, status = 200) =>
  NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });

const id = (value: unknown): value is string =>
  typeof value === "string" && isUuid(value);

function parseLines(input: unknown): Line[] | null {
  if (
    !Array.isArray(input) ||
    !input.length ||
    input.length > maxTranscriptLines
  )
    return null;
  let length = 0;
  const lines: Line[] = [];
  for (const item of input) {
    const { speaker, text } = (item ?? {}) as Record<string, unknown>;
    if (
      (speaker !== "you" && speaker !== "them") ||
      typeof text !== "string" ||
      !text.trim()
    )
      return null;
    length += text.length;
    lines.push({ speaker, text: text.replaceAll("\0", "").trim() });
  }
  return length > maxTranscriptLength ? null : lines;
}

/** Drafts a finished call's write-up for review. */
export function postCloseout(request: NextRequest) {
  return authenticated(
    request,
    "member",
    "No closeout: check that the configured AI provider is running.",
    ({ key, accountId, useCaseId = null, title, lines, endedAt }, user) =>
      withWorkspaceDb(user.workspaceId, async () => {
        const parsed = parseLines(lines);
        const name =
          typeof title === "string"
            ? title.replaceAll("\0", "").trim().slice(0, 200)
            : "";
        if (!id(key) || !name || !parsed)
          return json(
            { error: "Send a key, a title and the transcript." },
            400,
          );
        const scope =
          id(accountId) && (useCaseId === null || id(useCaseId))
            ? await callScope(accountId, useCaseId as string | null)
            : undefined;
        if (!scope)
          return json({ error: "Account or use case not found." }, 404);
        const existing = await findCloseout(key);
        if (existing) return json(existing);
        // A retry says when the call really ended.
        const now = Date.now();
        const ended = new Date(
          typeof endedAt === "number" && endedAt > 0 && endedAt < now
            ? endedAt
            : now,
        );
        return json(
          await saveCloseout(
            {
              ...scope,
              key,
              title: name,
              userId: user.id,
              endedAt: ended,
            },
            await extractCall(parsed, ended),
          ),
          201,
        );
      }),
  );
}

export function postItemReview(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  return authenticated(
    request,
    "member",
    "The item could not be saved.",
    async ({ action }, user) => {
      const { id: item } = await params;
      if (action !== "approve" && action !== "dismiss")
        return json({ error: "Choose approve or dismiss." }, 400);
      if (!isUuid(item))
        return json({ error: "This item was not found." }, 404);
      try {
        return json({
          status: await withWorkspaceDb(user.workspaceId, () =>
            reviewItem(item, action === "approve", user.id),
          ),
        });
      } catch (cause) {
        if (cause instanceof ReviewError)
          return json({ error: cause.message }, cause.status);
        if (
          cause instanceof InvalidActivity ||
          cause instanceof InvalidAskUseCase
        )
          return json({ error: "The use case no longer matches." }, 409);
        throw cause;
      }
    },
  );
}
