// The owner's consent for an agent, as /consent leaves it: the MCP route lets a token in only while
// that consent exists (and only with the scopes it still grants).
import { authOauthClients, authOauthConsents } from "@/modules/core/db/auth-oauth-schema";
import { authUsers } from "@/modules/core/db/auth-schema";
import type { Database } from "@/lib/db";

export const AGENT_OWNER_ID = "owner-id";
const ALL = [
  "openid",
  "offline_access",
  "brahua:read",
  "brahua:proposals.write",
  "brahua:status.write",
];

/** Creates the owner (once) and the client, and records a consent for `scopes`. */
export async function grantConsent(db: Database, clientId: string, scopes: string[] = ALL) {
  await db
    .insert(authUsers)
    .values({ id: AGENT_OWNER_ID, name: "owner", email: "owner@example.com", emailVerified: true })
    .onConflictDoNothing();
  await db
    .insert(authOauthClients)
    .values({ id: `client:${clientId}`, clientId, redirectUris: ["http://localhost/callback"] })
    .onConflictDoNothing();
  await db.insert(authOauthConsents).values({
    id: `consent:${clientId}`,
    clientId,
    userId: AGENT_OWNER_ID,
    scopes,
    createdAt: new Date(),
    updatedAt: new Date(),
  });
}
