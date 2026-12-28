import { and, eq, isNull, ne, sql } from "drizzle-orm";
import { getSystemDb } from "@/db";
import {
  emailVerificationTokens,
  passwordResetTokens,
  userIdentities,
  users,
  workspaceMembers,
} from "@/db/schema";
import { getDefaultWorkspaceId } from "@/db/workspaces";
import { DISABLED_PASSWORD_HASH, NO_PASSWORD_HASH } from "./auth";
import {
  createSession,
  insertOwnedWorkspace,
  revokeUserSessions,
} from "./auth-store";
import { isHostedMode } from "./deployment-mode";
import type { GoogleSignInError } from "./google-auth-errors";
import type { GoogleProfile } from "./google-oidc";

const provider = "google";
const now = sql`now()`;

function database() {
  const db = getSystemDb();
  if (!db) throw new Error("Database unavailable");
  return db;
}

/**
 * Moves an account to the address Google now reports, so that whoever receives
 * mail at the old one cannot recover the account.
 */
async function followEmailChange(
  tx: Parameters<Parameters<ReturnType<typeof database>["transaction"]>[0]>[0],
  userId: string,
  previous: string,
  email: string,
) {
  const [user] = await tx
    .select({ id: users.id })
    .from(users)
    .where(
      and(
        eq(users.id, userId),
        eq(users.email, previous),
        ne(users.passwordHash, DISABLED_PASSWORD_HASH),
      ),
    )
    .for("update");
  if (!user) return;
  const [taken] = await tx
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, email));
  if (taken) return;
  await tx
    .update(users)
    .set({ email, updatedAt: now })
    .where(eq(users.id, userId));
  await tx
    .update(userIdentities)
    .set({ email })
    .where(
      and(
        eq(userIdentities.userId, userId),
        eq(userIdentities.provider, provider),
      ),
    );
  await tx
    .update(passwordResetTokens)
    .set({ usedAt: now })
    .where(
      and(
        eq(passwordResetTokens.userId, userId),
        isNull(passwordResetTokens.usedAt),
      ),
    );
}

/** Finds, links or creates the account behind a verified Google profile. */
async function resolveUser(
  profile: GoogleProfile,
): Promise<{ userId: string } | { error: GoogleSignInError }> {
  const { subject, email, name } = profile;
  return database().transaction(async (tx) => {
    const bySubject = and(
      eq(userIdentities.provider, provider),
      eq(userIdentities.providerSubject, subject),
    );
    const findIdentity = () =>
      tx
        .select({
          userId: userIdentities.userId,
          email: userIdentities.email,
        })
        .from(userIdentities)
        .where(bySubject);
    const [identity] = await findIdentity();
    if (identity) {
      if (profile.authoritative && identity.email !== email)
        await followEmailChange(tx, identity.userId, identity.email, email);
      return { userId: identity.userId };
    }
    if (!profile.authoritative) return { error: "untrusted_email" };

    const [existing] = await tx
      .select({
        id: users.id,
        passwordHash: users.passwordHash,
        emailVerifiedAt: users.emailVerifiedAt,
      })
      .from(users)
      .where(eq(users.email, email))
      .for("no key update");

    if (existing) {
      if (existing.passwordHash === DISABLED_PASSWORD_HASH)
        return { error: "no_access" };
      const [linked] = await tx
        .insert(userIdentities)
        .values({
          userId: existing.id,
          provider,
          providerSubject: subject,
          email,
        })
        .onConflictDoNothing()
        .returning({ id: userIdentities.id });
      if (!linked) {
        const [concurrent] = await findIdentity();
        return concurrent?.userId === existing.id
          ? { userId: existing.id }
          : { error: "account_conflict" };
      }
      // Whoever registered an unverified address never proved they own it, so
      // their password and links must not outlive the owner's sign-in.
      if (!existing.emailVerifiedAt) {
        await tx
          .update(users)
          .set({
            name,
            passwordHash: NO_PASSWORD_HASH,
            emailVerifiedAt: now,
            updatedAt: now,
          })
          .where(eq(users.id, existing.id));
        await tx
          .update(emailVerificationTokens)
          .set({ usedAt: now })
          .where(
            and(
              eq(emailVerificationTokens.userId, existing.id),
              isNull(emailVerificationTokens.usedAt),
            ),
          );
        await revokeUserSessions(tx, existing.id);
      }
      return { userId: existing.id };
    }

    const hosted = isHostedMode();
    if (!hosted) {
      await tx.execute(sql`LOCK TABLE users IN SHARE ROW EXCLUSIVE MODE`);
      const [owner] = await tx
        .select({ id: users.id })
        .from(users)
        .where(ne(users.passwordHash, DISABLED_PASSWORD_HASH))
        .limit(1);
      if (owner) return { error: "no_account" };
    }
    const [user] = await tx
      .insert(users)
      .values({
        email,
        name,
        passwordHash: NO_PASSWORD_HASH,
        emailVerifiedAt: now,
      })
      .onConflictDoNothing({ target: users.email })
      .returning({ id: users.id });
    if (!user) return { error: "failed" };
    if (hosted) await insertOwnedWorkspace(tx, user.id, name);
    else
      await tx.insert(workspaceMembers).values({
        workspaceId: await getDefaultWorkspaceId(tx),
        userId: user.id,
        role: "owner",
      });
    await tx
      .insert(userIdentities)
      .values({ userId: user.id, provider, providerSubject: subject, email });
    return { userId: user.id };
  });
}

export async function signInWithGoogle(
  profile: GoogleProfile,
): Promise<{ token: string } | { error: GoogleSignInError }> {
  const result = await resolveUser(profile);
  if ("error" in result) return result;
  const token = await createSession(result.userId);
  return token ? { token } : { error: "no_access" };
}
