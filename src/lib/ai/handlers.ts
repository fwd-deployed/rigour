import { type NextRequest, NextResponse } from "next/server";
import { isUuid } from "../accounts";
import { SESSION_COOKIE } from "../auth";
import { resolveSession } from "../session";
import { answerQuestion } from "./rag";
import { getAiSettings, saveAiSettings, SettingsError } from "./settings";

const headers = { "Cache-Control": "no-store" };
const json = (body: object, status = 200) =>
  NextResponse.json(body, { status, headers });
const error = (message: string, status = 400) =>
  json({ error: message }, status);

export async function authenticated(
  request: NextRequest,
  failure: string,
  action: (body: Record<string, unknown>) => Promise<Response>,
) {
  try {
    if (!(await resolveSession(request.cookies.get(SESSION_COOKIE)?.value)))
      return error("Sign in to continue.", 401);
    if (request.method === "GET") return await action({});
    if (
      request.headers.get("content-type")?.split(";")[0].trim() !==
      "application/json"
    )
      return error("Expected a JSON request.", 415);
    const body: unknown = await request.json().catch(() => null);
    if (!body || typeof body !== "object") return error("Invalid JSON.");
    return await action(body as Record<string, unknown>);
  } catch (cause) {
    if (cause instanceof SettingsError) return error(cause.message);
    console.error(failure, cause instanceof Error ? cause.message : "");
    return error(failure, 503);
  }
}

export function postAnswer(request: NextRequest) {
  return authenticated(
    request,
    "No answer: check that the configured AI provider is running.",
    async ({ question, accountId, useCaseId }) => {
      const query = typeof question === "string" ? question.trim() : "";
      if (!query || query.length > 500)
        return error("Enter a question of up to 500 characters.");
      for (const id of [accountId, useCaseId])
        if (id !== undefined && (typeof id !== "string" || !isUuid(id)))
          return error("Account or use case not found.", 404);
      return json(
        await answerQuestion({
          query,
          accountId: accountId as string | undefined,
          useCaseId: useCaseId as string | undefined,
        }),
      );
    },
  );
}

export function getSettings(request: NextRequest) {
  return authenticated(request, "AI settings are unavailable.", async () =>
    json(await getAiSettings()),
  );
}

export function putSettings(request: NextRequest) {
  return authenticated(
    request,
    "AI settings could not be saved.",
    async (body) => {
      await saveAiSettings(body);
      return json(await getAiSettings());
    },
  );
}
