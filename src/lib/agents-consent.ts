// Server side of /consent (SPEC-agents, A2). Better Auth redirects here with the authorize
// request's parameters, signed (`sig`, `exp`). The page shows nothing it has not verified.
import "server-only";
import { verifyOAuthQueryParams } from "@better-auth/oauth-provider";
import { agentClientName } from "@/modules/agents/agent-access";
import { getAuth } from "./auth";
import { getDb } from "./db";

export type ConsentRequest = { clientId: string; clientName: string | null; scopes: string[] };

type SearchParams = Record<string, string | string[] | undefined>;

/** The request to show, or null when the query is missing, tampered with or expired. */
export async function readConsentRequest(params: SearchParams): Promise<ConsentRequest | null> {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (typeof value === "string") query.append(key, value);
    // A repeated parameter is never part of a signed query the provider made: refuse it.
    else if (Array.isArray(value)) return null;
  }
  const { secret } = await getAuth().$context;
  if (!(await verifyOAuthQueryParams(query.toString(), secret))) return null;

  const clientId = query.get("client_id");
  if (!clientId) return null;
  const scopes = (query.get("scope") ?? "").split(" ").filter(Boolean);
  return { clientId, clientName: await agentClientName(getDb(), clientId), scopes };
}
