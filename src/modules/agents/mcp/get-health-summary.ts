import { z } from "zod";
import { selectHealthSummaryForAgents } from "@/modules/health/contracts";
import { defineAgentTool } from "../define-agent-tool";
import { READ_SCOPE } from "../scopes";

export const getHealthSummaryTool = defineAgentTool({
  name: "get_health_summary",
  title: "Entrenos",
  description:
    "Workouts of the last 4 weeks: day, routine, minutes and new records of each, and sessions per week.",
  scope: READ_SCOPE,
  input: z.object({}),
  run: async (_input, { db, now }) => selectHealthSummaryForAgents(db, now),
});
