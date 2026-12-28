import { NextRequest, NextResponse } from "next/server";
import { recordAuditEvent } from "./audit";
import {
  DISABLED_PASSWORD_HASH,
  hashPassword,
  isOpaqueToken,
  SESSION_COOKIE,
  SESSION_TTL,
  verifyPassword,
} from "./auth";
import {
  consumePasswordResetToken,
  consumeVerificationToken,
  createFirstUser,
  createHostedUser,
  createSession,
  findUserForLogin,
  issuePasswordResetToken,
  issueVerificationToken,
  revokeSessionByToken,
  type WorkspaceUser,
} from "./auth-store";
import { isHostedMode } from "./deployment-mode";
import { sendPasswordResetEmail, sendVerificationEmail } from "./email";
import { resolveSession } from "./session";
import { checkRateLimit, rateLimitResponse } from "./rate-limit";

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
const verificationDeliveryError =
  "Could not send the verification email. Try again in a minute.";

export function cookieOptions(request: NextRequest, maxAge: number) {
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
  token: string,
  status = 200,
) {
  const response = json({ user }, status);
  response.cookies.set(
    SESSION_COOKIE,
    token,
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

export async function jsonFields(request: NextRequest) {
  if (!expectsJson(request)) return error("Expected a JSON request.", 415);
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return error("Invalid JSON.", 400);
  }
  if (!body || typeof body !== "object" || Array.isArray(body))
    return error("Invalid request.", 400);
  return body as Record<string, unknown>;
}

export function normalizedEmail(value: unknown) {
  const email = typeof value === "string" ? value.trim().toLowerCase() : "";
  return email.length <= 254 &&
    /^[^\s@<>,;:"()\\]+@[^\s@<>,;:"()\\]+\.[^\s@<>,;:"()\\]+$/.test(email) &&
    !email.includes("\0")
    ? email
    : null;
}

async function credentials(request: NextRequest) {
  const fields = await jsonFields(request);
  if (fields instanceof Response) return fields;
  const email = normalizedEmail(fields.email);
  const password = typeof fields.password === "string" ? fields.password : "";
  const name = typeof fields.name === "string" ? fields.name.trim() : "";
  if (!email || !password || Buffer.byteLength(password) > 128) {
    return error("Enter a valid email and password (up to 128 bytes).", 400);
  }
  return { email, password, name, workspaceName: fields.workspaceName };
}

export function publicUrl(request: NextRequest, path: string) {
  const url = new URL(path, process.env.APP_URL || request.nextUrl.origin);
  if (url.protocol !== "https:" && url.protocol !== "http:")
    throw new Error("APP_URL must be an HTTP(S) URL.");
  return url;
}

export function authLink(
  request: NextRequest,
  path: "/verify-email" | "/reset-password" | "/invite",
  token: string,
) {
  const url = publicUrl(request, path);
  url.searchParams.set("token", token);
  return url.href;
}

async function deliverVerification(
  request: NextRequest,
  user: WorkspaceUser,
  token: string,
) {
  await sendVerificationEmail({
    to: user.email,
    name: user.name,
    verifyUrl: authLink(request, "/verify-email", token),
  });
}

function logVerificationFailure() {
  console.error(
    "Could not send the email verification link. Check email configuration.",
  );
}

export async function signup(request: NextRequest) {
  const input = await credentials(request);
  if (input instanceof Response) return input;
  if (
    !input.name ||
    input.name.length > 100 ||
    input.name.includes("\0") ||
    input.password.length < 12
  ) {
    return error("Enter a name and a password of at least 12 characters.", 400);
  }

  const hosted = isHostedMode();
  const workspaceName =
    typeof input.workspaceName === "string" ? input.workspaceName.trim() : "";
  if (
    hosted &&
    ((input.workspaceName !== undefined &&
      typeof input.workspaceName !== "string") ||
      workspaceName.length > 100 ||
      workspaceName.includes("\0"))
  )
    return error("Enter a workspace name of up to 100 characters.", 400);

  try {
    const record = {
      email: input.email,
      name: input.name,
      passwordHash: await hashPassword(input.password),
    };
    if (hosted) {
      const result = await createHostedUser(
        record,
        workspaceName || input.name,
      );
      if (!result) return error("This email is already in use.", 409);
      await recordAuditEvent({
        action: "auth.signup",
        workspaceId: result.workspace.id,
        actorId: result.user.id,
      });
      const verificationEmailSent = await deliverVerification(
        request,
        result.user,
        result.token,
      ).then(
        () => true,
        () => {
          logVerificationFailure();
          return false;
        },
      );
      return json(
        {
          user: result.user,
          workspace: result.workspace,
          verificationRequired: true,
          verificationEmailSent,
        },
        201,
      );
    }
    const result = await createFirstUser(record);
    if (!result)
      return error(
        "Workspace signup is closed or this email is already in use.",
        409,
      );
    await recordAuditEvent({
      action: "auth.signup",
      workspaceId: result.workspaceId,
      actorId: result.user.id,
    });
    return authenticated(request, result.user, result.token, 201);
  } catch {
    return unavailable();
  }
}

export async function login(request: NextRequest) {
  const input = await credentials(request);
  if (input instanceof Response) return input;

  const accountLimit = checkRateLimit("auth/login:account", input.email, {
    limit: 30,
    windowMs: 60_000,
  });
  if (!accountLimit.allowed) return rateLimitResponse(accountLimit);

  try {
    const user = await findUserForLogin(input.email);
    const verified = await verifyPassword(
      input.password,
      user?.passwordHash ?? DISABLED_PASSWORD_HASH,
    );
    if (!user || !verified) {
      await recordAuditEvent({ action: "auth.login_failed" });
      return unauthorized();
    }
    if (isHostedMode() && !user.emailVerifiedAt) {
      await recordAuditEvent({ action: "auth.login_failed" });
      return error("Verify your email address before signing in.", 403);
    }
    const token = await createSession(user.id, user.passwordHash);
    if (!token) {
      await recordAuditEvent({ action: "auth.login_failed" });
      return unauthorized();
    }
    const session = await resolveSession(token);
    await recordAuditEvent({
      action: "auth.login",
      workspaceId: session?.workspaceId,
      actorId: user.id,
    });
    return authenticated(
      request,
      { id: user.id, email: user.email, name: user.name },
      token,
    );
  } catch {
    return unavailable();
  }
}

export async function logout(request: NextRequest) {
  if (!expectsJson(request)) return error("Expected a JSON request.", 415);
  try {
    const token = request.cookies.get(SESSION_COOKIE)?.value;
    const session = token && (await revokeSessionByToken(token));
    if (session) await recordAuditEvent({ ...session, action: "auth.logout" });
    const response = new NextResponse(null, {
      status: 204,
      headers: { "Cache-Control": "no-store" },
    });
    response.cookies.set(SESSION_COOKIE, "", cookieOptions(request, 0));
    return response;
  } catch {
    return unavailable();
  }
}

export async function verifyEmail(request: NextRequest) {
  const fields = await jsonFields(request);
  if (fields instanceof Response) return fields;
  try {
    return typeof fields.token === "string" &&
      (await consumeVerificationToken(fields.token))
      ? json({ verified: true })
      : error("This verification link is invalid or has expired.", 400);
  } catch {
    return unavailable();
  }
}

export async function resendVerification(request: NextRequest) {
  const fields = await jsonFields(request);
  if (fields instanceof Response) return fields;
  const email = normalizedEmail(fields.email);
  if (!email) return error("Enter a valid email address.", 400);
  try {
    const result = await issueVerificationToken(email);
    if (result) {
      try {
        await deliverVerification(request, result.user, result.token);
      } catch {
        logVerificationFailure();
        return error(verificationDeliveryError, 503);
      }
    }
    return json({
      message: "If this address needs verification, we’ll send a link.",
    });
  } catch {
    return unavailable();
  }
}

export async function forgotPassword(request: NextRequest) {
  const fields = await jsonFields(request);
  if (fields instanceof Response) return fields;
  const email = normalizedEmail(fields.email);
  if (!email) return error("Enter a valid email address.", 400);

  try {
    const result = await issuePasswordResetToken(email);
    if (result) {
      await sendPasswordResetEmail({
        to: result.user.email,
        name: result.user.name,
        resetUrl: authLink(request, "/reset-password", result.token),
      });
    }
    return json({
      ok: true,
      message:
        "If an account exists for that email, we’ve sent a password reset link.",
    });
  } catch {
    return unavailable();
  }
}

export async function resetPassword(request: NextRequest) {
  const fields = await jsonFields(request);
  if (fields instanceof Response) return fields;
  const { token, password } = fields;
  const invalidLink = () =>
    error("This password reset link is invalid or has expired.", 400);
  if (typeof token !== "string" || !isOpaqueToken(token)) return invalidLink();
  if (
    typeof password !== "string" ||
    password.length < 12 ||
    Buffer.byteLength(password) > 128
  )
    return error(
      "Enter a password of at least 12 characters and up to 128 bytes.",
      400,
    );

  try {
    if (!(await consumePasswordResetToken(token, () => hashPassword(password))))
      return invalidLink();
    const response = json({ ok: true });
    response.cookies.set(SESSION_COOKIE, "", cookieOptions(request, 0));
    return response;
  } catch {
    return unavailable();
  }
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
