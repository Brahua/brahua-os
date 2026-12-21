// Composition root of what `agents` adds to Hoy (SPEC-agents v1.1 "Hoy", A5 part B): the card
// «N propuestas esperando», so `today` never imports `agents`. Like review-extensions.tsx: nothing
// to register; the page awaits `getPendingProposalsSlot()` with its other reads and renders the node
// (null when nothing waits). Decisión autónoma para revisar con el owner: no registry slot in
// `today` for a single consumer.
import "server-only";
import type { ReactNode } from "react";
import { getDb } from "@/lib/db";
import { countPendingProposals, PendingProposalsCard } from "@/modules/agents/contracts";

/** The card when at least one proposal waits for the owner, otherwise null. One query. */
export async function getPendingProposalsSlot(): Promise<ReactNode> {
  const count = await countPendingProposals(getDb());
  return count > 0 ? <PendingProposalsCard count={count} /> : null;
}
