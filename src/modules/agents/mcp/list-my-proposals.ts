import { z } from "zod";
import { PROPOSAL_STATUSES } from "../agents-constants";
import { defineAgentTool } from "../define-agent-tool";
import { selectMyProposals } from "../proposals";
import { READ_SCOPE } from "../scopes";
import { agentNameInput } from "./agent-input";

export const listMyProposalsTool = defineAgentTool({
  name: "list_my_proposals",
  title: "Mis propuestas",
  description:
    "Your own proposals, newest first, with their status (pending, approved, rejected, withdrawn) and the owner's note once decided. Read it at the start of a session and act on what was approved.",
  scope: READ_SCOPE,
  input: z.object({
    agent: agentNameInput,
    status: z.enum(PROPOSAL_STATUSES).optional(),
    limit: z.number().int().min(1).max(50).default(20),
  }),
  run: async ({ agent, status, limit }, { db, clientId }) => ({
    proposals: await selectMyProposals(db, { clientId, agent }, { status, limit }),
  }),
});
