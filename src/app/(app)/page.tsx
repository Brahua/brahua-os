import type { Metadata } from "next";
import { getPendingProposalsSlot } from "@/lib/agent-extensions";
import { requireOwner } from "@/lib/auth";
import { getTodayNoteSlot } from "@/lib/note-extensions";
import { getReviewInviteSlot } from "@/lib/review-extensions";
import { dayPartFor, formatLongDate, greetingFor, ownerDateKey } from "@/lib/time";
import { getFinanceTodaySummary } from "@/modules/finance/contracts";
import { getHabitsDueToday } from "@/modules/habits/contracts";
import { getHealthTodaySummary } from "@/modules/health/contracts";
import { getLearningTodaySummary } from "@/modules/learning/contracts";
import { getProjectsTodaySummary } from "@/modules/projects/contracts";
import { getTasksDoneTodayCount, getTasksTodaySummary } from "@/modules/tasks/contracts";
import { GreetingLine } from "@/modules/today/components/greeting-line";
import { isEveningCloseFor } from "@/modules/today/evening-close-server";
import { TodayBoard } from "@/modules/today/components/today-board";
import { TodayPayments } from "@/modules/today/components/today-payments";
import { TodayProjects } from "@/modules/today/components/today-projects";
import { TodayStudy } from "@/modules/today/components/today-study";
import { TodayTasks } from "@/modules/today/components/today-tasks";
import { TodayTraining, trainingCount } from "@/modules/today/components/today-training";
import { paymentsTally, TODAY_HEADING_ID } from "@/modules/today/today-board";
import { TODAY_COPY } from "@/modules/today/today-copy";

export const metadata: Metadata = { title: TODAY_COPY.pageTitle };

/**
 * Hoy (SPEC-today): the greeting, the date and the daily board. The greeting and date are
 * rendered on the server in Lima time, so the client never re-computes them (no hydration
 * mismatch). The board has no data of its own: the page reads the provider modules' contracts in
 * parallel, a fixed number of queries.
 */
export default async function Home() {
  await requireOwner();
  // One instant for the whole page: every section reads the same Lima day.
  const now = new Date();

  // One `Promise.all`, one entry per contract (SPEC-today "Lecturas"), each passed to its slot
  // of `TodayBoard` ("Día completo" reads the tasks completed today; "Pagos" is `finance`'s, F4;
  // "Estudio" is `learning`'s, L3; "Entreno" is `health`'s, E4).
  const [
    habits,
    tasks,
    projects,
    tasksDoneToday,
    payments,
    study,
    training,
    reviewInvite,
    todayNote,
    pendingProposals,
  ] = await Promise.all([
    getHabitsDueToday(now),
    getTasksTodaySummary(now),
    getProjectsTodaySummary(now),
    getTasksDoneTodayCount(now),
    getFinanceTodaySummary(now),
    getLearningTodaySummary(now),
    getHealthTodaySummary(now),
    // W4: the invitation to close the week (Sunday 18:00 → Monday 23:59 Lima), or null.
    getReviewInviteSlot(now),
    // N1 of notes: «Nota de hoy» (or «Seguir la nota de hoy») under the greeting.
    getTodayNoteSlot(now),
    // A5 of agents: «N propuestas esperando», or null when nothing waits.
    getPendingProposalsSlot(),
  ]);
  const today = ownerDateKey(now);
  // evening-close-ritual: from 20:00 (Lima) the header turns into the close of the day.
  const closing = await isEveningCloseFor(now);

  return (
    // Bottom padding grows with the notice (--toast-offset): every tap leaves a "Deshacer"
    // notice, and the last row of pads must stay reachable under it at full scroll.
    <div className="mx-auto flex w-full max-w-(--content-max) flex-col gap-10 px-4 py-8 pb-[calc(7rem+var(--toast-offset,0px))] md:px-6 lg:py-12 lg:pb-[calc(7rem+var(--toast-offset,0px))]">
      {reviewInvite}
      {pendingProposals}
      <TodayBoard
        closing={closing}
        header={
          // Inside the board's providers: the line under the greeting follows the live tally.
          <header className="flex flex-col gap-2">
            <p className="bo-text-label text-text-secondary">
              <time dateTime={ownerDateKey(now)}>{formatLongDate(now)}</time>
            </p>
            {/* tabIndex -1: focus lands here when a whole section leaves (TodaySlot). */}
            <h1 id={TODAY_HEADING_ID} tabIndex={-1} className="bo-text-display outline-none">
              {greetingFor(now)}
            </h1>
            <GreetingLine part={dayPartFor(now)} closing={closing} />
            {todayNote}
          </header>
        }
        today={today}
        habits={habits}
        tasks={{ count: tasks.length, content: <TodayTasks tasks={tasks} /> }}
        study={{ count: study.tracks.length, content: <TodayStudy summary={study} /> }}
        training={{ count: trainingCount(training), content: <TodayTraining summary={training} /> }}
        payments={{
          count: payments.length,
          blocking: paymentsTally(payments, today).blocking,
          content: <TodayPayments today={today} payments={payments} />,
        }}
        projects={{ count: projects.length, content: <TodayProjects projects={projects} /> }}
        dayComplete={{ tasksDoneToday }}
      />
    </div>
  );
}
