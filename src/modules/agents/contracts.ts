// What `agents` offers the rest of the app (SPEC-agents v1.1, A5). Shared by the two halves of A5:
// the /agents page (inbox, history, decisions) and what other screens show (the card on Hoy and the
// reminder of a new proposal), so neither has to reach into the other's files.
import "server-only";
import { and, count, eq, isNull } from "drizzle-orm";
import type { Database } from "@/lib/db";
import { agentProposals } from "./db/schema";

export { AGENTS_PATH } from "./agents-constants";

/**
 * How many proposals wait for the owner's decision: pending and not deleted. Hoy shows its card
 * only when this is above 0; one query.
 */
export async function countPendingProposals(db: Database): Promise<number> {
  const [row] = await db
    .select({ pending: count() })
    .from(agentProposals)
    .where(and(eq(agentProposals.status, "pending"), isNull(agentProposals.deletedAt)));
  return row?.pending ?? 0;
}

// A5 (part B): the card Hoy shows, composed by src/lib/agent-extensions.tsx.
export { PendingProposalsCard } from "./components/pending-proposals-card";
