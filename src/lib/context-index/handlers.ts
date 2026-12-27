import { type NextRequest, NextResponse } from "next/server";
import { isUuid } from "../accounts";
import { SESSION_COOKIE } from "../auth";
import { searchContext } from "../context-search";
import { embedTexts } from "../embeddings";
import { resolveSession } from "../session";
import { repoKey } from "./adapters";
import {
  addContextSource,
  indexAccount,
  indexAllAccounts,
  removeContextSource,
} from "./store";

type Context = { params: Promise<{ id: string }> };

const headers = { "Cache-Control": "no-store" };
const json = (body: object, status = 200) =>
  NextResponse.json(body, { status, headers });
const error = (message: string, status = 400) =>
  json({ error: message }, status);

async function authenticated(
  request: NextRequest,
  action: () => Promise<Response>,
) {
  try {
    if (!(await resolveSession(request.cookies.get(SESSION_COOKIE)?.value)))
      return error("Sign in to continue.", 401);
    return await action();
  } catch (cause) {
    console.error(
      "Context request failed.",
      cause instanceof Error ? cause.message : "",
    );
    return error("Context is unavailable. Try again shortly.", 503);
  }
}

async function readBody(request: NextRequest) {
  if (
    request.headers.get("content-type")?.split(";")[0].trim() !==
    "application/json"
  )
    return error("Expected a JSON request.", 415);
  try {
    const body: unknown = await request.json();
    return body && typeof body === "object"
      ? (body as Record<string, unknown>)
      : error("Invalid JSON.");
  } catch {
    return error("Invalid JSON.");
  }
}

function sourceUrl(value: unknown) {
  const url =
    typeof value === "string" && value.length <= 2000
      ? URL.parse(value.trim())
      : null;
  if (url?.protocol !== "https:" || url.username || url.password) return null;
  if (url.hostname !== "github.com") return url.href;
  // A repository, not a page inside one.
  const repo = repoKey(url.href);
  return repo && url.pathname.split("/").filter(Boolean).length === 2
    ? `https://github.com/${repo}`
    : null;
}

export function getAccountContext(request: NextRequest, { params }: Context) {
  return authenticated(request, async () => {
    const { id } = await params;
    if (!isUuid(id)) return error("Account not found.", 404);
    const query = request.nextUrl.searchParams.get("q")?.trim();
    if (!query || query.length > 500)
      return error("Enter a question of up to 500 characters.");
    const [embedding] = await embedTexts([query]);
    const results = await searchContext({ accountId: id, query, embedding });
    return json({ results });
  });
}

export function postContextSource(request: NextRequest, { params }: Context) {
  return authenticated(request, async () => {
    const { id } = await params;
    if (!isUuid(id)) return error("Account not found.", 404);
    const body = await readBody(request);
    if (body instanceof Response) return body;
    const url = sourceUrl(body.url);
    if (!url)
      return error(
        "Enter an https Markdown URL or a GitHub repository URL such as https://github.com/owner/repo.",
      );
    return (await addContextSource(id, url))
      ? json({ url }, 201)
      : error("Account not found.", 404);
  });
}

export function deleteContextSource(request: NextRequest, { params }: Context) {
  return authenticated(request, async () => {
    const { id } = await params;
    const body = await readBody(request);
    if (body instanceof Response) return body;
    const { sourceId } = body;
    return isUuid(id) &&
      typeof sourceId === "string" &&
      isUuid(sourceId) &&
      (await removeContextSource(id, sourceId))
      ? new NextResponse(null, { status: 204, headers })
      : error("Source not found.", 404);
  });
}

export function postContextIndex(request: NextRequest) {
  return authenticated(request, async () => {
    const body = await readBody(request);
    if (body instanceof Response) return body;
    const { accountId } = body;
    if (accountId === undefined) return json(await indexAllAccounts());
    if (typeof accountId !== "string" || !isUuid(accountId))
      return error("Account not found.", 404);
    return json(await indexAccount(accountId));
  });
}
