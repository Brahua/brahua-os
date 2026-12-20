import { z } from "zod";
import { PROJECT_STATUSES, selectProjectsForAgents } from "@/modules/projects/contracts";
import { defineAgentTool } from "../define-agent-tool";
import { READ_SCOPE } from "../scopes";

export const listProjectsTool = defineAgentTool({
  name: "list_projects",
  title: "Proyectos",
  description:
    "The owner's projects with status, life area, objective, progress (whole percent) and dates. Optionally only some statuses (idea, active, paused, maintenance, done, canceled).",
  scope: READ_SCOPE,
  input: z.object({
    statuses: z.array(z.enum(PROJECT_STATUSES)).max(PROJECT_STATUSES.length).optional(),
  }),
  run: async ({ statuses }, { db }) => ({
    projects: await selectProjectsForAgents(db, { statuses }),
  }),
});
