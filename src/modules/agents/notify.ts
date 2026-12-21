// The reads behind the reminder of a new proposal (A5, part B). Agents' own data layer: the source
// (reminders-source.ts) asks which proposals may still need a notice and, right before speaking,
// whether one is still pending.
import "server-only";
import { and, eq, gte, isNull } from "drizzle-orm";
import type { Database } from "@/lib/db";
import type { AgentName } from "./agents-constants";
import { agentProposals } from "./db/schema";

export type ProposalToNotify = {
  id: string;
  agent: AgentName;
  title: string;
  createdAt: Date;
};

/** Pending, not deleted proposals created at `since` or later, oldest first. */
export async function selectProposalsToNotify(
  db: Database,
  since: Date,
): Promise<ProposalToNotify[]> {
  return db
    .select({
      id: agentProposals.id,
      agent: agentProposals.agent,
      title: agentProposals.title,
      createdAt: agentProposals.createdAt,
    })
    .from(agentProposals)
    .where(
      and(
        eq(agentProposals.status, "pending"),
        isNull(agentProposals.deletedAt),
        gte(agentProposals.createdAt, since),
      ),
    )
    .orderBy(agentProposals.createdAt, agentProposals.id);
}

/** The proposal as the notice names it, or null once it was decided, withdrawn or deleted. */
export async function selectPendingProposal(
  db: Database,
  id: string,
): Promise<{ agent: AgentName; title: string } | null> {
  const [row] = await db
    .select({ agent: agentProposals.agent, title: agentProposals.title })
    .from(agentProposals)
    .where(
      and(
        eq(agentProposals.id, id),
        eq(agentProposals.status, "pending"),
        isNull(agentProposals.deletedAt),
      ),
    );
  return row ?? null;
}
