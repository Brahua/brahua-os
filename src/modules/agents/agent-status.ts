import "server-only";
import { eq } from "drizzle-orm";
import type { Database } from "@/lib/db";
import { AGENT_IDLE_AFTER_MS, type AgentState } from "./agents-constants";
import { agentStatus } from "./db/schema";
import { recordEvent, type AgentSigner } from "./proposals";

// What each agent is doing (SPEC-agents v1.1 "Estado del agente", A4): the base of /agents' strip
// (A5) and of the virtual office. One row per agent name; idle is derived on read, without cron.

/**
 * What the agent is doing now: one row per agent name, last writer wins. The audit trail records a
 * change only (another state, line or client): an agent that reports the same thing in a loop just
 * moves `last_seen_at`, so `agent_events` can't grow without bound (security review of A4, M2).
 */
export async function setAgentStatus(
  db: Database,
  signer: AgentSigner,
  { state, activity }: { state: AgentState; activity: string | null },
  now: Date,
): Promise<{ changed: boolean }> {
  return db.transaction(async (tx) => {
    const values = { agentClientId: signer.clientId, state, activity, lastSeenAt: now };
    const [previous] = await tx
      .select({
        agentClientId: agentStatus.agentClientId,
        state: agentStatus.state,
        activity: agentStatus.activity,
      })
      .from(agentStatus)
      .where(eq(agentStatus.agent, signer.agent))
      .for("update");
    await tx
      .insert(agentStatus)
      .values({ agent: signer.agent, ...values })
      .onConflictDoUpdate({ target: agentStatus.agent, set: values });
    const changed =
      !previous ||
      previous.state !== state ||
      previous.activity !== activity ||
      previous.agentClientId !== signer.clientId;
    if (changed) await recordEvent(tx, signer, "set_status", null);
    return { changed };
  });
}

/** The state as read: anyone without news for 30 min is idle (no cron). */
export function effectiveState(state: AgentState, lastSeenAt: Date, now: Date): AgentState {
  return now.getTime() - lastSeenAt.getTime() >= AGENT_IDLE_AFTER_MS ? "idle" : state;
}
