// Tables `agents` offers to `pnpm db:export` (src/lib/data-export.ts): the proposals with the
// owner's answers, the agents' status and the audit trail. Deleted proposals are included on
// purpose: the export is the owner's history. They hold no tokens (OAuth tables are excluded).
import type { ExportableTable } from "@/lib/data-export";
import { agentEvents, agentProposals, agentStatus } from "./db/schema";

export const agentsExportTables: ExportableTable[] = [
  { table: agentProposals, orderBy: [agentProposals.createdAt, agentProposals.id] },
  { table: agentStatus, orderBy: [agentStatus.agent] },
  { table: agentEvents, orderBy: [agentEvents.createdAt, agentEvents.id] },
];
