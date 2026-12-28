import { type NextRequest, NextResponse } from "next/server";
import { getDb } from "@/db";
import { withWorkspaceDb } from "@/db/workspaces";
import { isUuid } from "../accounts";
import { recordAuditEvent } from "../audit";
import type { SessionUser, WorkspaceRole } from "../auth-store";
import { requireWorkspaceRole } from "../rbac";
import { AiQuotaError, AiSecurityError } from "./http";
import { answerQuestion } from "./rag";
import { enqueueWorkspaceReembed } from "./reembed";
import { getAiSettings, saveAiSettings, SettingsError } from "./settings";

const headers = { "Cache-Control": "no-store" };
const json = (body: object, status = 200) =>
  NextResponse.json(body, { status, headers });
const error = (message: string, status = 400) =>
  json({ error: message }, status);

export async function authenticated(
  request: NextRequest,
  minRole: WorkspaceRole,
  failure: string,
  action: (
    body: Record<string, unknown>,
    user: SessionUser,
  ) => Promise<Response>,
) {
  try {
    const auth = await requireWorkspaceRole(request, minRole);
    if (!auth.ok) return auth.response;
    if (request.method === "GET") return await action({}, auth.user);
    if (
      request.headers.get("content-type")?.split(";")[0].trim() !==
      "application/json"
    )
      return error("Expected a JSON request.", 415);
    const body: unknown = await request.json().catch(() => null);
    if (!body || typeof body !== "object") return error("Invalid JSON.");
    return await action(body as Record<string, unknown>, auth.user);
  } catch (cause) {
    if (cause instanceof SettingsError || cause instanceof AiSecurityError)
      return error(cause.message, 400);
    if (cause instanceof AiQuotaError) return error(cause.message, 429);
    console.error(failure, cause instanceof Error ? cause.message : "");
    return error(failure, 503);
  }
}

export function postAnswer(request: NextRequest) {
  return authenticated(
    request,
    "viewer",
    "No answer: check that the configured AI provider is running.",
    async ({ question, accountId, useCaseId }, user) => {
      const query = typeof question === "string" ? question.trim() : "";
      if (!query || query.length > 500)
        return error("Enter a question of up to 500 characters.");
      for (const id of [accountId, useCaseId])
        if (id !== undefined && (typeof id !== "string" || !isUuid(id)))
          return error("Account or use case not found.", 404);
      const run = () =>
        answerQuestion({
          query,
          accountId: accountId as string | undefined,
          useCaseId: useCaseId as string | undefined,
        });
      return json(
        getDb() ? await withWorkspaceDb(user.workspaceId, run) : await run(),
      );
    },
  );
}

export function getSettings(request: NextRequest) {
  return authenticated(
    request,
    "admin",
    "AI settings are unavailable.",
    async (_body, user) => json(await getAiSettings(user.workspaceId)),
  );
}

export function putSettings(
  request: NextRequest,
  defer?: (task: () => void | Promise<void>) => void,
) {
  return authenticated(
    request,
    "admin",
    "AI settings could not be saved.",
    async (body, user) => {
      const saved = await saveAiSettings(body, user.workspaceId);
      await recordAuditEvent({
        action: "ai_settings.updated",
        workspaceId: user.workspaceId,
        actorId: user.id,
      });
      if (saved?.reembedTriggered) {
        enqueueWorkspaceReembed(saved.workspaceId, defer);
      }
      return json({
        ...(await getAiSettings(user.workspaceId)),
        reembedTriggered: Boolean(saved?.reembedTriggered),
      });
    },
  );
}
