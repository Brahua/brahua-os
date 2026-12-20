import { z } from "zod";
import { ownerDayStart } from "@/lib/time";
import { selectTasksForAgents } from "@/modules/tasks/contracts";
import { defineAgentTool } from "../define-agent-tool";
import { READ_SCOPE } from "../scopes";

export const TASKS_PAGE_MAX = 100;
const day = z.iso.date();

export const listTasksTool = defineAgentTool({
  name: "list_tasks",
  title: "Tareas",
  description:
    "Tasks, paginated, newest first (soonest due first with dueBefore). Pending only unless includeDone. Filters: inbox (pending tasks with no area and no project), projectId, dueBefore (YYYY-MM-DD: pending tasks due on or before it), doneSince (YYYY-MM-DD: only tasks done since that day in Lima; overrides includeDone). Pass the returned nextOffset to read the next page.",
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
      doneSince: input.doneSince ? ownerDayStart(input.doneSince) : undefined,
      includeDone: input.includeDone,
      limit: input.limit,
      offset: input.offset,
    });
    return { tasks, nextOffset: hasMore ? input.offset + tasks.length : null };
  },
});
