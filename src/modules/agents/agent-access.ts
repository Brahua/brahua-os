// Ajustes → Agentes (SPEC-agents, A2): which agents the owner let in, and revoking one.
//
// The plugin's own /oauth2/delete-consent only deletes the consent row; the agent's refresh
// tokens keep working. Revoking here deletes the consent AND revokes every live refresh token of
// that agent in one transaction, so the agent must ask again. Access tokens are JWTs (≤ 1 h), but
// /api/mcp requires the consent on every request (src/lib/agents-mcp.ts), so they stop at once.
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import type { Database } from "@/lib/db";
import {
  authOauthAccessTokens,
  authOauthClients,
  authOauthConsents,
  authOauthRefreshTokens,
} from "@/modules/core/db/auth-oauth-schema";
import { authVerifications } from "@/modules/core/db/auth-schema";

export type AgentConnection = {
  clientId: string;
  /** client_name from the agent's metadata document; null if it sent none. */
  name: string | null;
  scopes: string[];
  connectedAt: Date | null;
};

export async function listAgentConnections(
  db: Database,
  userId: string,
): Promise<AgentConnection[]> {
  const rows = await db
    .select({
      clientId: authOauthConsents.clientId,
      name: authOauthClients.name,
      scopes: authOauthConsents.scopes,
      connectedAt: authOauthConsents.createdAt,
    })
    .from(authOauthConsents)
    .innerJoin(authOauthClients, eq(authOauthClients.clientId, authOauthConsents.clientId))
    .where(eq(authOauthConsents.userId, userId))
    .orderBy(asc(authOauthConsents.createdAt));
  return rows.map((row) => ({ ...row, scopes: row.scopes ?? [] }));
}

/** Idempotent: revoking an agent that is not connected does nothing. */
export async function revokeAgentAccess(
  db: Database,
  userId: string,
  clientId: string,
): Promise<void> {
  await db.transaction(async (tx) => {
    const now = new Date();
    await tx
      .update(authOauthRefreshTokens)
      .set({ revoked: now })
      .where(
        and(
          eq(authOauthRefreshTokens.userId, userId),
          eq(authOauthRefreshTokens.clientId, clientId),
          isNull(authOauthRefreshTokens.revoked),
        ),
      );
    // Opaque access tokens (if any were stored) go too; JWT access tokens just expire.
    await tx
      .update(authOauthAccessTokens)
      .set({ revoked: now })
      .where(
        and(
          eq(authOauthAccessTokens.userId, userId),
          eq(authOauthAccessTokens.clientId, clientId),
          isNull(authOauthAccessTokens.revoked),
        ),
      );
    // A code issued just before revoking (10 min) would otherwise buy a new refresh token
    // (security review of A2, L1). The plugin stores it as JSON in the verification table.
    await tx
      .delete(authVerifications)
      .where(
        and(
          sql`${authVerifications.value}::jsonb ->> 'type' = 'authorization_code'`,
          sql`${authVerifications.value}::jsonb ->> 'userId' = ${userId}`,
          sql`${authVerifications.value}::jsonb -> 'query' ->> 'client_id' = ${clientId}`,
        ),
      );
    await tx
      .delete(authOauthConsents)
      .where(and(eq(authOauthConsents.userId, userId), eq(authOauthConsents.clientId, clientId)));
  });
}

/** client_name of an agent that already resolved its metadata (CIMD), for the consent page. */
export async function agentClientName(db: Database, clientId: string): Promise<string | null> {
  const [row] = await db
    .select({ name: authOauthClients.name })
    .from(authOauthClients)
    .where(eq(authOauthClients.clientId, clientId));
  return row?.name?.trim() || null;
}
