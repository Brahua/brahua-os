// OAuth discovery documents for the agents (SPEC-agents, A2). Better Auth answers them, but Next
// only routes /api/auth/* to its handler, so these /.well-known routes forward the request as is.
// GET only, no cookie needed: they publish metadata, never data. Only the exact paths the handler
// knows return 200; anything else under them is its 404.
import { getAuth } from "./auth";

export function forwardDiscovery(request: Request): Promise<Response> {
  return getAuth().handler(request);
}
