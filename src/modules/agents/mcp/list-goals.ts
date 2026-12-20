import { z } from "zod";
import { ownerDateKey } from "@/lib/time";
import { selectGoalsForAgents } from "@/modules/goals/contracts";
import { defineAgentTool } from "../define-agent-tool";
import { READ_SCOPE } from "../scopes";

export const listGoalsTool = defineAgentTool({
  name: "list_goals",
  title: "Metas",
  description:
    "The goals of this year and quarter (not archived, not over) with their value, target and pace sentence, and this week's objective.",
  scope: READ_SCOPE,
  input: z.object({}),
  run: async (_input, { db, now }) => selectGoalsForAgents(db, ownerDateKey(now)),
});
