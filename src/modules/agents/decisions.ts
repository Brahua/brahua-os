import "server-only";
import { and, asc, desc, eq, gt, inArray, isNull } from "drizzle-orm";
import type { Database } from "@/lib/db";
import { effectiveState } from "./agent-status";
import {
  AGENT_NAMES,
  DECISION_UNDO_WINDOW_MS,
  type AgentName,
  type AgentState,
  type ProposalStatus,
} from "./agents-constants";
import { agentProposals, agentStatus } from "./db/schema";

// The owner's side of the proposals (SPEC-agents v1.1 "Pantallas", A5): what /agents reads, and the
// decision with its exact undo. Every write is one UPDATE whose WHERE holds the state it expects,
// so two decisions at once can't both win and an undo never reverts a newer change.

export type Decision = "approved" | "rejected";

/** One proposal as the owner's page shows it. `agent` is the self-declared name (display only). */
export type InboxProposal = {
  id: string;
  agent: AgentName;
  title: string;
  body: string;
  options: string[];
  recommendation: string;
  ifNotDone: string | null;
  status: ProposalStatus;
  ownerNote: string | null;
  createdAt: string;
  decidedAt: string | null;
};

export type AgentStrip = {
  agent: AgentName;
  state: AgentState;
  activity: string | null;
  lastSeenAt: string | null;
};

/** History entries shown (newest first); older ones stay in the database and in the export. */
export const HISTORY_LIMIT = 50;

const PROPOSAL_COLUMNS = {
  id: agentProposals.id,
  agent: agentProposals.agent,
  title: agentProposals.title,
  body: agentProposals.body,
  options: agentProposals.options,
  recommendation: agentProposals.recommendation,
  ifNotDone: agentProposals.ifNotDone,
  status: agentProposals.status,
  ownerNote: agentProposals.ownerNote,
  createdAt: agentProposals.createdAt,
  decidedAt: agentProposals.decidedAt,
};

type ProposalRow = Pick<typeof agentProposals.$inferSelect, keyof typeof PROPOSAL_COLUMNS>;

function toView(row: ProposalRow): InboxProposal {
  return {
    ...row,
    createdAt: row.createdAt.toISOString(),
    decidedAt: row.decidedAt?.toISOString() ?? null,
  };
}

/**
 * Everything /agents shows: one strip entry per known agent (idle when it never reported or has
 * been quiet for 30 min), the pending proposals (oldest first: the one waiting longest on top) and
 * the latest decided or withdrawn ones.
 */
export async function readAgentsPage(
  db: Database,
  now: Date,
): Promise<{ agents: AgentStrip[]; pending: InboxProposal[]; history: InboxProposal[] }> {
  const [statuses, pending, history] = await Promise.all([
    db
      .select({
        agent: agentStatus.agent,
        state: agentStatus.state,
        activity: agentStatus.activity,
        lastSeenAt: agentStatus.lastSeenAt,
      })
      .from(agentStatus),
    db
      .select(PROPOSAL_COLUMNS)
      .from(agentProposals)
      .where(and(eq(agentProposals.status, "pending"), isNull(agentProposals.deletedAt)))
      .orderBy(asc(agentProposals.createdAt), asc(agentProposals.id)),
    db
      .select(PROPOSAL_COLUMNS)
      .from(agentProposals)
      .where(
        and(
          inArray(agentProposals.status, ["approved", "rejected", "withdrawn"]),
          isNull(agentProposals.deletedAt),
        ),
      )
      .orderBy(desc(agentProposals.updatedAt), desc(agentProposals.id))
      .limit(HISTORY_LIMIT),
  ]);
  const byAgent = new Map(statuses.map((row) => [row.agent, row]));
  const agents = AGENT_NAMES.map((agent): AgentStrip => {
    const row = byAgent.get(agent);
    if (!row) return { agent, state: "idle", activity: null, lastSeenAt: null };
    const state = effectiveState(row.state, row.lastSeenAt, now);
    return {
      agent,
      state,
      // An idle agent is doing nothing: its last line would read as current.
      activity: state === "idle" ? null : row.activity,
      lastSeenAt: row.lastSeenAt.toISOString(),
    };
  });
  return { agents, pending: pending.map(toView), history: history.map(toView) };
}

/** What a decision set, so its «Deshacer» can check the row still holds exactly that. */
export type DecisionStamp = { id: string; decision: Decision; decidedAt: string };

/**
 * Approves or rejects a pending, not deleted proposal, stamped with the request's `now`. Null when
 * there is none (missing, deleted, already decided or withdrawn): of two decisions at once, the
 * second finds the row no longer pending.
 */
export async function decideProposal(
  db: Database,
  { id, decision, note }: { id: string; decision: Decision; note: string | null },
  now: Date,
): Promise<DecisionStamp | null> {
  // Milliseconds only: the stamp travels as an ISO string and must compare equal (CLAUDE.md,
  // learning). A JS Date has no microseconds, so `now` is already exact.
  const [row] = await db
    .update(agentProposals)
    .set({ status: decision, ownerNote: note, decidedAt: now, updatedAt: now })
    .where(
      and(
        eq(agentProposals.id, id),
        eq(agentProposals.status, "pending"),
        isNull(agentProposals.deletedAt),
      ),
    )
    .returning({ id: agentProposals.id, decidedAt: agentProposals.decidedAt });
  if (!row?.decidedAt) return null;
  return { id: row.id, decision, decidedAt: row.decidedAt.toISOString() };
}

/**
 * Exact undo of a decision: back to pending, without note or date, only if the row still holds the
 * decision and the stamp this undo carries (and is not deleted). False otherwise («cambió mientras
 * tanto»): decided again, undone already, or deleted. Nor once DECISION_UNDO_WINDOW_MS has passed
 * since the decision (the agent may have acted on it).
 */
export async function undoDecision(
  db: Database,
  { id, decision, decidedAt }: DecisionStamp,
  now: Date,
): Promise<boolean> {
  const [row] = await db
    .update(agentProposals)
    .set({ status: "pending", ownerNote: null, decidedAt: null, updatedAt: now })
    .where(
      and(
        eq(agentProposals.id, id),
        eq(agentProposals.status, decision),
        eq(agentProposals.decidedAt, new Date(decidedAt)),
        gt(agentProposals.decidedAt, new Date(now.getTime() - DECISION_UNDO_WINDOW_MS)),
        isNull(agentProposals.deletedAt),
      ),
    )
    .returning({ id: agentProposals.id });
  return row !== undefined;
}
