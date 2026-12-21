import { z } from "zod";
import { AgentToolError, defineAgentTool } from "../define-agent-tool";
import { withdrawProposal } from "../proposals";
import { PROPOSALS_SCOPE } from "../scopes";
import { agentNameInput } from "./agent-input";

export const NOT_WITHDRAWABLE_MESSAGE =
  "No hay una propuesta tuya pendiente con ese id (ya se decidió, se retiró o es de otro agente).";

export const withdrawProposalTool = defineAgentTool({
  name: "withdraw_proposal",
  title: "Retirar una propuesta",
  description:
    "Withdraw one of your own proposals while it is still pending (it no longer applies).",
  scope: PROPOSALS_SCOPE,
  input: z.object({ agent: agentNameInput, id: z.uuid() }),
  run: async ({ agent, id }, { db, clientId }) => {
    if (!(await withdrawProposal(db, { clientId, agent }, id))) {
      throw new AgentToolError(NOT_WITHDRAWABLE_MESSAGE);
    }
    return { id, status: "withdrawn" };
  },
});
