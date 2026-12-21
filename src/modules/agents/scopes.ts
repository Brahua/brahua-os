// The scopes an agent's token can carry (SPEC-agents "Alcances"). The list itself lives with the
// OAuth server (src/lib/agents-oauth.ts, read by the consent screen too); tools name theirs here.
import type { AgentScope } from "@/lib/agents-oauth";

export type { AgentScope } from "@/lib/agents-oauth";

/** Read every module except finance. */
export const READ_SCOPE = "brahua:read" satisfies AgentScope;

/** Leave and withdraw proposals. */
export const PROPOSALS_SCOPE = "brahua:proposals.write" satisfies AgentScope;

/** Say what the agent is doing. */
export const STATUS_SCOPE = "brahua:status.write" satisfies AgentScope;
