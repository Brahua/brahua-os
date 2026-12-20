import { z } from "zod";
import { selectProjectForAgents } from "@/modules/projects/contracts";
import { selectTasksForAgents } from "@/modules/tasks/contracts";
import { defineAgentTool } from "../define-agent-tool";
import { READ_SCOPE } from "../scopes";

/** The pending tasks shown with a project (the rest come through list_tasks). */
const PROJECT_TASKS_LIMIT = 100;

export const getProjectTool = defineAgentTool({
  name: "get_project",
  title: "Proyecto",
  description:
    "One project by id: its fields, notes (Markdown), milestones, links and pending tasks (up to 100; use list_tasks with projectId for more or for done ones).",
  scope: READ_SCOPE,
  input: z.object({ id: z.uuid() }),
  run: async ({ id }, { db }) => {
    const project = await selectProjectForAgents(db, id);
    if (!project) return { project: null };
    const { tasks, hasMore } = await selectTasksForAgents(db, {
      projectId: id,
      limit: PROJECT_TASKS_LIMIT,
      offset: 0,
    });
    return { project: { ...project, pendingTasks: tasks, moreTasks: hasMore } };
  },
});
