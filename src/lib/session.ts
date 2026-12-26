import { cookies } from "next/headers";
import { getSessionSecret, readSessionToken, SESSION_COOKIE } from "./auth";
import { findWorkspaceUser } from "./auth-store";

export async function resolveSession(token?: string) {
  const secret = getSessionSecret();
  if (!secret || !token) return null;
  const id = readSessionToken(token, secret);
  return id ? findWorkspaceUser(id) : null;
}

export async function currentUser() {
  const jar = await cookies();
  try {
    return await resolveSession(jar.get(SESSION_COOKIE)?.value);
  } catch {
    return null;
  }
}
