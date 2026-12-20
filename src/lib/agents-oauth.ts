// OAuth authorization server for the owner's AI agents (SPEC-agents, A2). Server-safe constants
// shared by src/lib/auth.ts, the MCP route (A3), /consent and Ajustes → Agentes.

/** Where the MCP server lives (A3). Access tokens are audience-bound to this URL. */
export const MCP_PATH = "/api/mcp";
export const CONSENT_PATH = "/consent";

/** The protected resource identifier: the MCP endpoint on this deployment's own origin. */
export function mcpResource(baseURL: string): string {
  return new URL(MCP_PATH, baseURL).toString();
}

/**
 * Scopes the agents can ask for. `openid` and `offline_access` are the authorization server's
 * (identity and refresh tokens); the `brahua:*` ones are what the MCP tools check (A3, A4).
 * Finance has no scope on purpose (decisión del owner, 2026-12-20).
 */
export const AGENT_SCOPES = [
  "brahua:read",
  "brahua:tasks.create",
  "brahua:proposals.write",
  "brahua:status.write",
] as const;
export type AgentScope = (typeof AGENT_SCOPES)[number];

export const OAUTH_SCOPES = ["openid", "offline_access", ...AGENT_SCOPES] as const;

/** SPEC-agents: access 1 h, refresh 30 days (the plugin's defaults, written out). */
export const AGENT_ACCESS_TOKEN_TTL = 60 * 60;
export const AGENT_REFRESH_TOKEN_TTL = 30 * 24 * 60 * 60;

/** Better Auth model names of the plugin tables (src/modules/core/db/auth-oauth-schema.ts). */
export const OAUTH_MODEL_NAMES = {
  jwks: "auth_jwks",
  oauthClient: "auth_oauth_clients",
  oauthResource: "auth_oauth_resources",
  oauthClientResource: "auth_oauth_client_resources",
  oauthRefreshToken: "auth_oauth_refresh_tokens",
  oauthAccessToken: "auth_oauth_access_tokens",
  oauthConsent: "auth_oauth_consents",
  oauthClientAssertion: "auth_oauth_client_assertions",
} as const;

/** Claude Code's Client ID Metadata Document (its OAuth client_id; client_name «Claude Code»). */
export const CLAUDE_CODE_CLIENT_ID = "https://claude.ai/oauth/claude-code-client-metadata";

/**
 * The exact client_ids (CIMD URLs) that may connect (security review of A2, M1). Without a list,
 * anyone could make the server fetch any public URL and store a client row for it before any
 * sign-in. A3 found Claude Code's document (SPEC-agents, open question 3): only that one.
 */
export const AGENT_CLIENT_IDS: readonly string[] = [CLAUDE_CODE_CLIENT_ID];

/** Whether an agent's client_id is one of `allowed`, exactly (https only). */
export function isAgentClientAllowed(clientIdUrl: string, allowed: readonly string[]): boolean {
  return clientIdUrl.startsWith("https://") && allowed.includes(clientIdUrl);
}
