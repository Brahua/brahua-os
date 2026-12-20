import { z } from "zod";
import { selectTracksForAgents } from "@/modules/learning/contracts";
import { defineAgentTool } from "../define-agent-tool";
import { READ_SCOPE } from "../scopes";

export const listLearningTool = defineAgentTool({
  name: "list_learning",
  title: "Aprendizaje",
  description:
    "Courses and learning paths with status, steps done of total, the next steps, and study minutes this week against the weekly target.",
  scope: READ_SCOPE,
  input: z.object({}),
  run: async (_input, { db, now }) => ({ tracks: await selectTracksForAgents(db, now) }),
});
