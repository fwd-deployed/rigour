import { cookies } from "next/headers";
import { isOpaqueToken, SESSION_COOKIE } from "./auth";
import { findSessionUser, type SessionUser } from "./auth-store";

export async function resolveSession(
  token?: string,
): Promise<SessionUser | null> {
  return token && isOpaqueToken(token) ? findSessionUser(token) : null;
}

export async function currentUser() {
  try {
    const jar = await cookies();
    return await resolveSession(jar.get(SESSION_COOKIE)?.value);
  } catch {
    return null;
  }
}
