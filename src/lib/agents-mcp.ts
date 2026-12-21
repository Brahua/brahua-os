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

/** The agent a verified token names, and the scopes it carries. */
export function agentFromClaims(claims: Record<string, unknown>): {
  clientId: string;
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
  return { clientId, scopes };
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
    (request, claims) => {
      // Only the declared length is checked: the SDK still caps a streamed body at 4 MiB.
      if (Number(request.headers.get("content-length") ?? 0) > MCP_MAX_BODY_BYTES) {
        return new Response(null, { status: 413 });
      }
      const { clientId, scopes } = agentFromClaims(claims);
      // The verifier requires `azp`; a token without a client is refused here too, never stored.
      if (!clientId) return new Response(null, { status: 401 });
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
    },
  );
}
