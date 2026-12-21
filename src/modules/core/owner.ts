// Owner account management for `pnpm auth:owner` (and the E2E setup). Server/scripts only.
import { randomUUID } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import { and, eq } from "drizzle-orm";
import { normalizeEmail } from "@/lib/auth-env";
import type { Database } from "@/lib/db";
import {
  authOauthAccessTokens,
  authOauthConsents,
  authOauthRefreshTokens,
} from "./db/auth-oauth-schema";
import { authAccounts, authPasskeys, authSessions, authUsers } from "./db/auth-schema";

/** Better Auth's provider id for email + password accounts. */
export const CREDENTIAL_PROVIDER = "credential";

export type UpsertOwnerResult = {
  created: boolean;
  revokedSessions: number;
  revokedPasskeys: number;
  /** Agents (OAuth consents) disconnected. */
  revokedAgents: number;
};

/**
 * Creates the owner (verified email + credential account) or replaces its password hash.
 * Either way every existing session, passkey and agent connection of that user is removed
 * (recovery).
 */
export async function upsertOwner(
  db: Database,
  { email, password }: { email: string; password: string },
): Promise<UpsertOwnerResult> {
  const ownerEmail = normalizeEmail(email);
  const hash = await hashPassword(password);

  return db.transaction(async (tx) => {
    let [user] = await tx.select().from(authUsers).where(eq(authUsers.email, ownerEmail));
    const created = !user;
    if (!user) {
      [user] = await tx
        .insert(authUsers)
        .values({
          id: randomUUID(),
          name: ownerEmail.split("@")[0],
          email: ownerEmail,
          emailVerified: true,
        })
        .returning();
    }

    const [account] = await tx
      .select({ id: authAccounts.id })
      .from(authAccounts)
      .where(
        and(eq(authAccounts.userId, user.id), eq(authAccounts.providerId, CREDENTIAL_PROVIDER)),
      );
    if (account) {
      await tx.update(authAccounts).set({ password: hash }).where(eq(authAccounts.id, account.id));
    } else {
      // Better Auth finds the credential account by accountId === user id.
      await tx.insert(authAccounts).values({
        id: randomUUID(),
        accountId: user.id,
        providerId: CREDENTIAL_PROVIDER,
        userId: user.id,
        password: hash,
      });
    }

    const revoked = await tx
      .delete(authSessions)
      .where(eq(authSessions.userId, user.id))
      .returning({ id: authSessions.id });
    // Recovery means the account may be compromised: a passkey someone else added would be a
    // way back in, so every passkey goes too. The owner registers theirs again after signing in.
    const revokedPasskeys = await tx
      .delete(authPasskeys)
      .where(eq(authPasskeys.userId, user.id))
      .returning({ id: authPasskeys.id });
    // The same goes for the agents: their refresh tokens outlive the sessions on purpose, so they
    // are deleted here (access tokens first, they reference them) with the consents. Every user's,
    // not just this one's: the app has one owner, and a recovery under a new OWNER_EMAIL must not
    // leave the previous user's agents connected. The JWT access tokens already issued stop working
    // too, because /api/mcp requires a consent on every request.
    // Sessions are deleted above, before the refresh tokens: a refresh in flight copies its
    // session_id, so its new token either lands in time to be deleted or fails the foreign key.
    await tx.delete(authOauthAccessTokens);
    await tx.delete(authOauthRefreshTokens);
    const revokedAgents = await tx
      .delete(authOauthConsents)
      .returning({ id: authOauthConsents.id });
    return {
      created,
      revokedSessions: revoked.length,
      revokedPasskeys: revokedPasskeys.length,
      revokedAgents: revokedAgents.length,
    };
  });
}
