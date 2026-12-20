import { z } from "zod";
import { ownerDateKey } from "@/lib/time";
import { selectWeeklyObjectiveForAgents } from "@/modules/goals/contracts";
import { selectHabitsDueToday } from "@/modules/habits/contracts";
import { selectProjectsTodaySummary } from "@/modules/projects/contracts";
import { selectTasksTodaySummary } from "@/modules/tasks/contracts";
import { defineAgentTool } from "../define-agent-tool";
import { READ_SCOPE } from "../scopes";

/**
 * Today as the morning briefing tells it, without finance (no payments: SPEC-agents never exposes
 * finance): tasks due or overdue, habits due, projects due soon or blocked, the week's objective.
 */
export const getTodayTool = defineAgentTool({
  name: "get_today",
  title: "Hoy",
  description:
    "The owner's day: tasks due today or overdue, habits due today (done or not), projects due soon or blocked, and this week's objective. Nothing about money.",
  scope: READ_SCOPE,
  input: z.object({}),
  run: async (_input, { db, now }) => {
    const day = ownerDateKey(now);
    const [tasks, habits, projects, weeklyObjective] = await Promise.all([
      selectTasksTodaySummary(db, now),
      selectHabitsDueToday(db, now),
      selectProjectsTodaySummary(db, now),
      selectWeeklyObjectiveForAgents(db, day),
    ]);
    return {
      day,
      tasks: tasks.map((task) => ({
        id: task.id,
        title: task.title,
        priority: task.priority,
        dueDate: task.dueDate,
        dueTime: task.dueTime,
        overdue: task.due.kind === "overdue",
        project: task.project?.name ?? null,
      })),
      habits: habits.map((habit) => ({
        id: habit.id,
        name: habit.name,
        done: habit.quantity >= habit.target,
        logged: habit.quantity,
        target: habit.target,
        unit: habit.unit,
      })),
      projects: projects.map((project) => ({
        id: project.id,
        name: project.name,
        status: project.status,
        dueDate: project.dueDate,
        due: project.due?.label ?? null,
        blockedBy: project.blockedBy.map((blocker) => blocker.name),
      })),
      weeklyObjective,
    };
  },
});
