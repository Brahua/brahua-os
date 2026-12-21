import { z } from "zod";
import {
  PROPOSAL_BODY_MAX_LENGTH,
  PROPOSAL_IF_NOT_DONE_MAX_LENGTH,
  PROPOSAL_OPTION_MAX_LENGTH,
  PROPOSAL_OPTIONS_MAX,
  PROPOSAL_RECOMMENDATION_MAX_LENGTH,
  PROPOSAL_TITLE_MAX_LENGTH,
  PROPOSALS_PER_DAY,
} from "../agents-constants";
import { AgentToolError, defineAgentTool } from "../define-agent-tool";
import { createProposal, ProposalQuotaError } from "../proposals";
import { PROPOSALS_SCOPE } from "../scopes";
import { agentNameInput, lineInput, markdownInput } from "./agent-input";

export const PROPOSAL_QUOTA_MESSAGE = `Ya hay ${PROPOSALS_PER_DAY} propuestas hoy desde esta conexión (las comparten todos los agentes, también las retiradas): espera a mañana o junta las ideas en una.`;

export const createProposalTool = defineAgentTool({
  name: "create_proposal",
  title: "Dejar una propuesta",
  description: `Leave the owner a decision to approve or reject (pause a project, change a plan). It waits in the owner's inbox; approving runs nothing: read the answer later with list_my_proposals and act then. body is Markdown context; up to ${PROPOSAL_OPTIONS_MAX} options; at most ${PROPOSALS_PER_DAY} per day, shared by every agent on this connection (withdrawn ones still count). Never include money amounts or secrets.`,
  scope: PROPOSALS_SCOPE,
  input: z.object({
    agent: agentNameInput,
    title: lineInput(PROPOSAL_TITLE_MAX_LENGTH),
    body: markdownInput(PROPOSAL_BODY_MAX_LENGTH),
    options: z.array(lineInput(PROPOSAL_OPTION_MAX_LENGTH)).max(PROPOSAL_OPTIONS_MAX).default([]),
    recommendation: markdownInput(PROPOSAL_RECOMMENDATION_MAX_LENGTH),
    ifNotDone: markdownInput(PROPOSAL_IF_NOT_DONE_MAX_LENGTH).optional(),
  }),
  run: async ({ agent, ifNotDone, ...input }, { db, clientId, now }) => {
    try {
      return await createProposal(
        db,
        { clientId, agent },
        { ...input, ifNotDone: ifNotDone ?? null },
        now,
      );
    } catch (error) {
      if (error instanceof ProposalQuotaError) throw new AgentToolError(PROPOSAL_QUOTA_MESSAGE);
      throw error;
    }
  },
});
