import type { Metadata } from "next";
import { requireOwner } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { AGENTS_PAGE_COPY } from "@/modules/agents/agents-copy";
import { AgentsScreen } from "@/modules/agents/components/agents-screen";
import { readAgentsPage } from "@/modules/agents/decisions";

export const metadata: Metadata = { title: AGENTS_PAGE_COPY.metaTitle };

/** /agents (SPEC-agents v1.1 "Pantallas", A5): status strip, inbox and history of proposals. */
export default async function AgentsPage() {
  await requireOwner();
  const data = await readAgentsPage(getDb(), new Date());
  return <AgentsScreen {...data} />;
}
