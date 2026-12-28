import { type NextRequest, NextResponse } from "next/server";
import { isUuid } from "../accounts";
import { askAgent } from "../agent/agent";
import { resolveScope } from "../agent/records";
import { authenticated } from "../ai/handlers";
import { contextCards, mentionedCommitments, scopeWarnings } from "./detect";
import { extractTopics } from "./extract";
import { loadGraph } from "./store";

const maxLines = 12;
const maxLine = 2000;

const json = (body: object, status = 200) =>
  NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });

/**
 * Cards for recent call lines. Rules answer at once; `model: true` also asks
 * the configured model, which takes longer and finds other wordings.
 */
export function postLiveContext(request: NextRequest) {
  return authenticated(
    request,
    "viewer",
    "Context cards are unavailable.",
    async ({ accountId, useCaseId = null, lines, model }) => {
      if (
        !Array.isArray(lines) ||
        lines.length > maxLines ||
        !lines.every(
          (line) => typeof line === "string" && line.length <= maxLine,
        )
      )
        return json({ error: "Send up to 12 transcript lines." }, 400);
      const id = (value: unknown): value is string =>
        typeof value === "string" && isUuid(value);
      const graph =
        id(accountId) && (useCaseId === null || id(useCaseId))
          ? await loadGraph(accountId, useCaseId as string | null)
          : undefined;
      if (!graph) return json({ error: "Account or use case not found." }, 404);

      const spoken = (lines as string[]).join("\n");
      const extracted =
        model === true && spoken.trim()
          ? // An unavailable model still leaves the rules' cards.
            await extractTopics(lines as string[]).catch(() => undefined)
          : undefined;
      // The latest mention is the one quoted in a queued ask.
      const commitments = [
        ...(lines as string[])
          .toReversed()
          .flatMap((line) =>
            mentionedCommitments(line).map((item) => ({ ...item, line })),
          ),
        // What the rules recognise in a model's phrase, they have judged.
        ...(extracted?.commitments ?? [])
          .filter((item) => !mentionedCommitments(item.phrase).length)
          .map((item) => ({
            ...item,
            line:
              (lines as string[]).findLast((line) =>
                line.toLowerCase().includes(item.phrase.toLowerCase()),
              ) ?? item.phrase,
          })),
      ];
      return json({
        cards: [
          ...scopeWarnings(graph, commitments),
          ...contextCards(
            graph,
            [spoken, ...(extracted?.topics ?? [])].join("\n"),
          ),
        ],
      });
    },
  );
}

const maxQuestion = 500;

/** A two-line cited answer about the call's account. */
export function postLiveQuery(request: NextRequest) {
  return authenticated(
    request,
    "viewer",
    "No answer: check that the configured AI provider is running.",
    async ({ accountId, question }) => {
      const query = typeof question === "string" ? question.trim() : "";
      if (!query || query.length > maxQuestion)
        return json(
          { error: "Enter a question of up to 500 characters." },
          400,
        );
      const scope =
        accountId == null
          ? await resolveScope(undefined)
          : typeof accountId === "string" && isUuid(accountId)
            ? await resolveScope({ type: "account", id: accountId })
            : undefined;
      if (!scope) return json({ error: "Account not found." }, 404);
      const { answer, citations } = await askAgent(
        scope,
        [{ role: "user", content: query }],
        { brief: true },
      );
      return json({
        answer,
        citations: citations
          .slice(0, 3)
          .map(({ number, source_type, excerpt }) => ({
            number,
            sourceType: source_type,
            excerpt,
          })),
      });
    },
  );
}
