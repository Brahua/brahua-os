import { z } from "zod";
import { selectTasksForAgents } from "@/modules/tasks/contracts";
import { defineAgentTool } from "../define-agent-tool";
import { READ_SCOPE } from "../scopes";

export const TASKS_PAGE_MAX = 100;
const day = z.iso.date();

export const listTasksTool = defineAgentTool({
  name: "list_tasks",
  title: "Tareas",
  description:
    "Tasks, newest first, paginated. By default only pending ones. Filters: inbox (no area, no project), projectId, dueBefore (YYYY-MM-DD, pending due on or before), doneSince (YYYY-MM-DD, done since that day in Lima), includeDone. Pass the returned nextOffset to read the next page.",
  scope: READ_SCOPE,
  input: z.object({
    inbox: z.boolean().optional(),
    projectId: z.uuid().optional(),
    dueBefore: day.optional(),
    doneSince: day.optional(),
    includeDone: z.boolean().optional(),
    limit: z.number().int().min(1).max(TASKS_PAGE_MAX).default(50),
    offset: z.number().int().min(0).max(10_000).default(0),
  }),
  run: async (input, { db }) => {
    const { tasks, hasMore } = await selectTasksForAgents(db, {
      inbox: input.inbox,
      projectId: input.projectId,
      dueBefore: input.dueBefore,
      // 00:00 in Lima (UTC-5, no daylight saving) of that day.
      doneSince: input.doneSince ? new Date(`${input.doneSince}T05:00:00Z`) : undefined,
      includeDone: input.includeDone,
      limit: input.limit,
      offset: input.offset,
    });
    return { tasks, nextOffset: hasMore ? input.offset + tasks.length : null };
  },
});
