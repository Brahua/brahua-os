import { z } from "zod";
import { selectHabitsForAgents } from "@/modules/habits/contracts";
import { defineAgentTool } from "../define-agent-tool";
import { READ_SCOPE } from "../scopes";

export const listHabitsTool = defineAgentTool({
  name: "list_habits",
  title: "Hábitos",
  description:
    "The active habits with days done against days expected over the last 4 weeks, and each week's totals (complete days, done of expected).",
  scope: READ_SCOPE,
  input: z.object({}),
  run: async (_input, { db, now }) => selectHabitsForAgents(db, now),
});
