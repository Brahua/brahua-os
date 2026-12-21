// The agents' MCP endpoint (SPEC-agents, A3): Better Auth verifies the bearer token (signature,
// issuer, audience = this MCP resource, expiry) and requires `brahua:read`; then one MCP server
// per request serves the tools for that agent. Unauthenticated requests get a 401 with the RFC 9728
// `WWW-Authenticate` header so the client starts the OAuth flow; a token without `brahua:read`
// gets a 403 `insufficient_scope`.
//
// Protocol: 2026-07-28 per request, plus the 2025-era clients statelessly (the SDK's default):
// nothing is kept between requests either way (decisión autónoma para revisar con el owner).
import "server-only";
import { requireMcpAuth } from "@better-auth/mcp";
import { createMcpHandler } from "@modelcontextprotocol/server";
import { and, eq } from "drizzle-orm";
import { authOauthConsents } from "@/modules/core/db/auth-oauth-schema";
import { AGENT_TOOLS } from "@/modules/agents/tools";
import { buildAgentServer } from "@/modules/agents/server";
import type { AgentTool } from "@/modules/agents/define-agent-tool";
import { READ_SCOPE } from "@/modules/agents/scopes";
import { AGENT_SCOPES, mcpResource } from "./agents-oauth";
import type { Auth } from "./auth";
import type { Database } from "./db";
import { describeError } from "./describe-error";

/** The largest request body the agents may send: a proposal of 10 000 escaped characters fits. */
export const MCP_MAX_BODY_BYTES = 128 * 1024;

/** The agent a verified token names, the owner it acts for, and the scopes it carries. */
export function agentFromClaims(claims: Record<string, unknown>): {
  clientId: string;
  userId: string;
  scopes: Set<string>;
} {
  const clientId =
    typeof claims.azp === "string"
      ? claims.azp
      : typeof claims.client_id === "string"
        ? claims.client_id
        : "";
  // Only the scopes this version knows: a grant made before a scope was retired (A4 retired
  // `brahua:tasks.create`) keeps it on refresh, and it must never come back to life.
  const known = new Set<string>(AGENT_SCOPES);
  const scopes = new Set(
    typeof claims.scope === "string"
      ? claims.scope.split(" ").filter((scope) => known.has(scope))
      : [],
  );
  return { clientId, userId: typeof claims.sub === "string" ? claims.sub : "", scopes };
}

/**
 * The scopes the owner's consent still grants this agent, or null when there is none. Access
 * tokens are JWTs that live up to an hour; checking the consent on every request makes «Revocar
 * acceso» and `pnpm auth:owner` cut access at once instead of when the token expires.
 */
async function consentedScopes(
  db: Database,
  userId: string,
  clientId: string,
): Promise<Set<string> | null> {
  const [consent] = await db
    .select({ scopes: authOauthConsents.scopes })
    .from(authOauthConsents)
    .where(and(eq(authOauthConsents.userId, userId), eq(authOauthConsents.clientId, clientId)))
    .limit(1);
  return consent ? new Set(consent.scopes) : null;
}

function resourceMetadataUrl(baseURL: string): string {
  const resource = new URL(mcpResource(baseURL));
  return `${resource.origin}/.well-known/oauth-protected-resource${resource.pathname}`;
}

/**
 * A token that verified but no longer counts. RFC 6750 `invalid_token`, as the plugin answers a bad
 * token, so the client drops it and refreshes or signs in again instead of resending it; plus the
 * RFC 9728 metadata and the scopes to ask for.
 */
function unauthorized(baseURL: string): Response {
  const scope = [...AGENT_SCOPES, "offline_access"].join(" ");
  return new Response(null, {
    status: 401,
    headers: {
      "WWW-Authenticate":
        `Bearer error="invalid_token", error_description="consent revoked", ` +
        `resource_metadata="${resourceMetadataUrl(baseURL)}", scope="${scope}"`,
      "Access-Control-Expose-Headers": "WWW-Authenticate",
    },
  });
}

export function createAgentsMcpHandler({
  auth,
  db,
  baseURL,
  tools = AGENT_TOOLS,
  now = () => new Date(),
}: {
  auth: Auth;
  db: Database;
  baseURL: string;
  tools?: readonly AgentTool[];
  now?: () => Date;
}): (request: Request) => Promise<Response> {
  return requireMcpAuth(
    // Same instance at runtime; the plugin types `options.verification` from another core
    // version (`modelName` vs `storeInDatabase`). The integration test runs it for real.
    auth as unknown as Parameters<typeof requireMcpAuth>[0],
    async (request, claims) => {
      // Only the declared length is checked: the SDK still caps a streamed body at 4 MiB.
      if (Number(request.headers.get("content-length") ?? 0) > MCP_MAX_BODY_BYTES) {
        return new Response(null, { status: 413 });
      }
      const { clientId, userId, scopes: claimed } = agentFromClaims(claims);
      // The verifier requires `azp`; a token without a client is refused here too, never stored.
      if (!clientId || !userId) return unauthorized(baseURL);
      const granted = await consentedScopes(db, userId, clientId);
      if (!granted) return unauthorized(baseURL);
      // Only what both the token and the current consent grant (a narrower consent wins).
      const scopes = new Set([...claimed].filter((scope) => granted.has(scope)));
      if (!scopes.has(READ_SCOPE)) {
        return new Response(null, {
          status: 403,
          headers: {
            "WWW-Authenticate":
              `Bearer error="insufficient_scope", scope="${READ_SCOPE}", ` +
              `resource_metadata="${resourceMetadataUrl(baseURL)}"`,
            "Access-Control-Expose-Headers": "WWW-Authenticate",
          },
        });
      }
      const context = { db, clientId, scopes, now: now() };
      return createMcpHandler(() => buildAgentServer(tools, context), {
        // The SDK's own failures (outside a tool): only the error's name and code, never its text.
        onerror: (error) =>
          console.error(
            JSON.stringify({ level: "error", event: "agent_mcp_failed", ...describeError(error) }),
          ),
      }).fetch(request);
    },
    {
      resource: mcpResource(baseURL),
      requiredScopes: [READ_SCOPE],
      // The 401 names every agent scope, not just the one the route needs: clients such as Claude
      // Code ask for exactly what the challenge says, so with `brahua:read` alone no agent could
      // ever leave a proposal or report its status. `offline_access` goes too: without it the
      // token endpoint issues no refresh token and the agent has to sign in again every hour.
      // It is only asked for here; `requiredScopes` above is what lets a request in.
      challengeScopes: [...AGENT_SCOPES, "offline_access"],
      // Keep in step with `unauthorized()` above, which answers the same challenge.
    },
  );
}
