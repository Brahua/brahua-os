import { z } from "zod";
import { AGENT_ACTIVITY_MAX_LENGTH, AGENT_STATES } from "../agents-constants";
import { defineAgentTool } from "../define-agent-tool";
import { setAgentStatus } from "../agent-status";
import { STATUS_SCOPE } from "../scopes";
import { agentNameInput, lineInput } from "./agent-input";

export const setStatusTool = defineAgentTool({
  name: "set_status",
  title: "Contar qué hago",
  description: `Tell the owner what you are doing: working (with a short line, e.g. "revisión semanal"), waiting (on the owner) or idle when you finish. Without news for 30 minutes you show as idle. The line is at most ${AGENT_ACTIVITY_MAX_LENGTH} characters, no secrets.`,
  scope: STATUS_SCOPE,
  input: z.object({
    agent: agentNameInput,
    state: z.enum(AGENT_STATES),
    activity: lineInput(AGENT_ACTIVITY_MAX_LENGTH).optional(),
  }),
  run: async ({ agent, state, activity }, { db, clientId, now }) => {
    await setAgentStatus(db, { clientId, agent }, { state, activity: activity ?? null }, now);
    return { agent, state, activity: activity ?? null };
  },
});
