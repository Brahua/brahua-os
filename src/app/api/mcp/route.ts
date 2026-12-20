// The agents' MCP server (SPEC-agents, A3). POST only: the Streamable HTTP transport without
// server-to-client streams (every request is answered on its own response).
import { createAgentsMcpHandler } from "@/lib/agents-mcp";
import { getAuth, getAuthEnv } from "@/lib/auth";
import { getDb } from "@/lib/db";

export async function POST(request: Request): Promise<Response> {
  const handler = createAgentsMcpHandler({
    auth: getAuth(),
    db: getDb(),
    baseURL: getAuthEnv().baseURL,
  });
  return handler(request);
}
