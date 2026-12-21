import "server-only";
import { and, count, desc, eq, gte, isNull, sql } from "drizzle-orm";
import type { Database } from "@/lib/db";
import { ownerDateKey, ownerDayStart } from "@/lib/time";
import {
  AGENT_IDLE_AFTER_MS,
  PROPOSALS_PER_DAY,
  type AgentEventTool,
  type AgentName,
  type AgentState,
  type ProposalStatus,
} from "./agents-constants";
import { agentEvents, agentProposals, agentStatus } from "./db/schema";
import { AGENTS_ADVISORY_SPACE, agentQuotaKey } from "./lock-keys";

// The agents' own writes (SPEC-agents v1.1, A4): proposals, status and the audit trail. Every
// write is scoped by the OAuth client (`clientId`, the token's real identity) and signed with the
// self-declared `agent` name; only `agents` tables are touched here, never another module's.

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];

/** Who writes: the token's client and the name the agent declares (display only). */
export type AgentSigner = { clientId: string; agent: AgentName };

export type ProposalInput = {
  title: string;
  body: string;
  options: string[];
  recommendation: string;
  ifNotDone: string | null;
};

export type ProposalView = {
  id: string;
  agent: AgentName;
  title: string;
  status: ProposalStatus;
  ownerNote: string | null;
  createdAt: string;
  decidedAt: string | null;
};

/** The daily cap was reached: the agent is told, nothing is written. */
export class ProposalQuotaError extends Error {
  constructor() {
    super("proposal_quota");
    this.name = "ProposalQuotaError";
  }
}

async function recordEvent(
  tx: Tx | Database,
  signer: AgentSigner,
  tool: AgentEventTool,
  objectId: string | null,
) {
  await tx
    .insert(agentEvents)
    .values({ agentClientId: signer.clientId, agent: signer.agent, tool, objectId });
}

/**
 * A pending proposal, at most PROPOSALS_PER_DAY per client and Lima day. The quota lock is the
 * FIRST lock of the transaction (lock-keys.ts), so two calls at once count each other.
 */
export async function createProposal(
  db: Database,
  signer: AgentSigner,
  input: ProposalInput,
  now: Date,
): Promise<{ id: string; status: ProposalStatus }> {
  return db.transaction(async (tx) => {
    await tx.execute(
      sql`select pg_advisory_xact_lock(${sql.raw(String(AGENTS_ADVISORY_SPACE))}, hashtext(${agentQuotaKey(signer.clientId)}))`,
    );
    const [{ today }] = await tx
      .select({ today: count() })
      .from(agentProposals)
      .where(
        and(
          eq(agentProposals.agentClientId, signer.clientId),
          gte(agentProposals.createdAt, ownerDayStart(ownerDateKey(now))),
        ),
      );
    if (today >= PROPOSALS_PER_DAY) throw new ProposalQuotaError();
    const [row] = await tx
      .insert(agentProposals)
      // Stamped with the same clock the quota counts by (the request's `now`).
      .values({
        ...input,
        agent: signer.agent,
        agentClientId: signer.clientId,
        createdAt: now,
        updatedAt: now,
      })
      .returning({ id: agentProposals.id, status: agentProposals.status });
    await recordEvent(tx, signer, "create_proposal", row.id);
    return row;
  });
}

/**
 * Withdraws one of the signer's own pending proposals (same client and same agent name). Returns
 * false when there is none: another agent's, already decided, withdrawn or deleted.
 */
export async function withdrawProposal(
  db: Database,
  signer: AgentSigner,
  id: string,
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .update(agentProposals)
      .set({ status: "withdrawn" })
      .where(
        and(
          eq(agentProposals.id, id),
          eq(agentProposals.agentClientId, signer.clientId),
          eq(agentProposals.agent, signer.agent),
          eq(agentProposals.status, "pending"),
          isNull(agentProposals.deletedAt),
        ),
      )
      .returning({ id: agentProposals.id });
    if (!row) return false;
    await recordEvent(tx, signer, "withdraw_proposal", row.id);
    return true;
  });
}

/** The signer's own proposals, newest first, with the owner's answer once decided. */
export async function selectMyProposals(
  db: Database,
  signer: AgentSigner,
  { status, limit }: { status?: ProposalStatus; limit: number },
): Promise<ProposalView[]> {
  const rows = await db
    .select({
      id: agentProposals.id,
      agent: agentProposals.agent,
      title: agentProposals.title,
      status: agentProposals.status,
      ownerNote: agentProposals.ownerNote,
      createdAt: agentProposals.createdAt,
      decidedAt: agentProposals.decidedAt,
    })
    .from(agentProposals)
    .where(
      and(
        eq(agentProposals.agentClientId, signer.clientId),
        eq(agentProposals.agent, signer.agent),
        isNull(agentProposals.deletedAt),
        status ? eq(agentProposals.status, status) : undefined,
      ),
    )
    .orderBy(desc(agentProposals.createdAt), desc(agentProposals.id))
    .limit(limit);
  return rows.map((row) => ({
    ...row,
    createdAt: row.createdAt.toISOString(),
    decidedAt: row.decidedAt?.toISOString() ?? null,
  }));
}

/** What the agent is doing now: one row per agent name, last writer wins. */
export async function setAgentStatus(
  db: Database,
  signer: AgentSigner,
  { state, activity }: { state: AgentState; activity: string | null },
  now: Date,
): Promise<void> {
  await db.transaction(async (tx) => {
    const values = { agentClientId: signer.clientId, state, activity, lastSeenAt: now };
    await tx
      .insert(agentStatus)
      .values({ agent: signer.agent, ...values })
      .onConflictDoUpdate({ target: agentStatus.agent, set: values });
    await recordEvent(tx, signer, "set_status", null);
  });
}

/** The state as read: anyone without news for 30 min is idle (no cron). */
export function effectiveState(state: AgentState, lastSeenAt: Date, now: Date): AgentState {
  return now.getTime() - lastSeenAt.getTime() >= AGENT_IDLE_AFTER_MS ? "idle" : state;
}
