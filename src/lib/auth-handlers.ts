import { NextRequest, NextResponse } from "next/server";
import {
  createSessionToken,
  DISABLED_PASSWORD_HASH,
  getSessionSecret,
  hashPassword,
  SESSION_COOKIE,
  SESSION_TTL,
  verifyPassword,
} from "./auth";
import {
  createFirstUser,
  findUserForLogin,
  type WorkspaceUser,
} from "./auth-store";
import { resolveSession } from "./session";

function json(body: object, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

function error(message: string, status: number) {
  return json({ error: message }, status);
}

const unavailable = () =>
  error(
    "Authentication is unavailable. Check the workspace configuration.",
    503,
  );
const unauthorized = () => error("Email or password is incorrect.", 401);

function cookieOptions(request: NextRequest, maxAge: number) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure:
      request.headers.get("x-forwarded-proto") === "https" ||
      request.nextUrl.protocol === "https:",
    path: "/",
    maxAge,
  };
}

function authenticated(
  request: NextRequest,
  user: WorkspaceUser,
  secret: string,
  status = 200,
) {
  const response = json({ user }, status);
  response.cookies.set(
    SESSION_COOKIE,
    createSessionToken(user.id, secret),
    cookieOptions(request, SESSION_TTL),
  );
  return response;
}

function expectsJson(request: NextRequest) {
  return (
    request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() ===
    "application/json"
  );
}

async function credentials(request: NextRequest) {
  if (!expectsJson(request)) return error("Expected a JSON request.", 415);
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return error("Invalid JSON.", 400);
  }
  if (!body || typeof body !== "object" || Array.isArray(body))
    return error("Invalid credentials.", 400);
  const fields = body as Record<string, unknown>;
  const email =
    typeof fields.email === "string" ? fields.email.trim().toLowerCase() : "";
  const password = typeof fields.password === "string" ? fields.password : "";
  const name = typeof fields.name === "string" ? fields.name.trim() : "";
  if (
    email.length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
    !password ||
    Buffer.byteLength(password) > 128
  ) {
    return error("Enter a valid email and password (up to 128 bytes).", 400);
  }
  return { email, password, name };
}

export async function signup(request: NextRequest) {
  const secret = getSessionSecret();
  if (!secret) return unavailable();
  const input = await credentials(request);
  if (input instanceof Response) return input;
  if (!input.name || input.name.length > 100 || input.password.length < 12) {
    return error("Enter a name and a password of at least 12 characters.", 400);
  }

  try {
    const user = await createFirstUser({
      email: input.email,
      name: input.name,
      passwordHash: await hashPassword(input.password),
    });
    if (!user)
      return error(
        "Workspace signup is closed or this email is already in use.",
        409,
      );
    return authenticated(request, user, secret, 201);
  } catch {
    return unavailable();
  }
}

export async function login(request: NextRequest) {
  const secret = getSessionSecret();
  if (!secret) return unavailable();
  const input = await credentials(request);
  if (input instanceof Response) return input;

  try {
    const user = await findUserForLogin(input.email);
    const verified = await verifyPassword(
      input.password,
      user?.passwordHash ?? DISABLED_PASSWORD_HASH,
    );
    if (!user || !verified) return unauthorized();
    return authenticated(
      request,
      { id: user.id, email: user.email, name: user.name },
      secret,
    );
  } catch {
    return unavailable();
  }
}

export function logout(request: NextRequest) {
  if (!expectsJson(request)) return error("Expected a JSON request.", 415);
  const response = new NextResponse(null, {
    status: 204,
    headers: { "Cache-Control": "no-store" },
  });
  response.cookies.set(SESSION_COOKIE, "", cookieOptions(request, 0));
  return response;
}

export async function me(request: NextRequest) {
  try {
    const user = await resolveSession(
      request.cookies.get(SESSION_COOKIE)?.value,
    );
    return user ? json({ user }) : error("Sign in to continue.", 401);
  } catch {
    return unavailable();
  }
}
