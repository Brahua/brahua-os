// What `health` offers other modules (E4, SPEC-health "Contratos"). Only `today` and
// `weekly-review` may import it (eslint.config.mjs; `today` also reaches the routes and the
// «Entreno» card, `components/training-today`). Server only: every read checks the owner.
import "server-only";
import { and, desc, eq, gte, isNotNull, isNull, lt } from "drizzle-orm";
import { requireOwner } from "@/lib/auth";
import { getDb, type Database } from "@/lib/db";
import { ownerDateKey } from "@/lib/time";
import { selectCheckHabitOpenToday } from "@/modules/habits/contracts";
import { healthRoutines, healthSessions } from "./db/schema";
import { selectNewRecordCounts } from "./records-data";
import { selectOpenSession, selectRotationRoutines } from "./sessions";
import { selectSettingsRow } from "./settings";
import {
  buildTodaySummary,
  limaWeekBounds,
  type HealthTodaySummary,
  type HealthWeekReview,
} from "./today-summary";

export type { HealthTodaySummary, HealthWeekReview } from "./today-summary";

/**
 * Hoy's «Entreno» (SPEC-health "Hoy"): the open session, the routine the rotation says and whether
 * the linked habit is due today (Lima's day of `now`) and not done. Three reads, plus the habit's
 * when one is linked and no session is open. Checks the owner.
 */
export async function getHealthTodaySummary(now: Date): Promise<HealthTodaySummary> {
  await requireOwner();
  const db = getDb();
  const [open, routines, settings] = await Promise.all([
    selectOpenSession(db),
    selectRotationRoutines(db),
    selectSettingsRow(db),
  ]);
  // With a session open the card is «Entreno en curso» whatever the habit says; without a live
  // routine there is nothing to start, so the habit isn't read either.
  const habitDue =
    open === null && routines.length > 0 && settings?.habitId
      ? await selectCheckHabitOpenToday(db, settings.habitId, now)
      : false;
  return buildTodaySummary(open, routines, habitDue);
}

/**
 * The weekly review's «Entreno» (SPEC-health "Revisión semanal"): the finished, live sessions that
 * started in the Lima week of `weekStart` (any day of it reads that week) and the new records set
 * in them. A malformed day reads nothing (zeros). Two queries (one without sessions). Checks the
 * owner.
 */
export async function getHealthWeekReview(weekStart: string): Promise<HealthWeekReview> {
  await requireOwner();
  const bounds = limaWeekBounds(weekStart);
  if (!bounds) return { sessions: 0, records: 0 };
  const db = getDb();
  const rows = await db
    .select({ id: healthSessions.id })
    .from(healthSessions)
    .where(
      and(
        isNull(healthSessions.deletedAt),
        isNotNull(healthSessions.endedAt),
        gte(healthSessions.startedAt, bounds.from),
        lt(healthSessions.startedAt, bounds.to),
      ),
    );
  const counts = await selectNewRecordCounts(
    db,
    rows.map((row) => row.id),
  );
  let records = 0;
  for (const count of counts.values()) records += count;
  return { sessions: rows.length, records };
}

// --- Reads for the owner's agents (SPEC-agents, A3) --------------------------------------------
// Trusts its caller (the MCP route checks the agent's token). Session notes stay out.

export type HealthSummaryForAgents = {
  /** Finished sessions since `since` (an ISO instant: a Monday 00:00 in Lima), newest first. */
  since: string;
  sessions: { day: string; routine: string | null; minutes: number; newRecords: number }[];
  /** Sessions per Lima week (its Monday), the newest first. */
  perWeek: { weekStart: string; sessions: number }[];
};

const WEEKS_FOR_AGENTS = 4;

/** The finished, live sessions of the last 4 weeks, as of `now`. */
export async function selectHealthSummaryForAgents(
  db: Database,
  now: Date,
): Promise<HealthSummaryForAgents> {
  // From the Monday (Lima) 3 weeks before this week's: whole weeks, this one included.
  const thisWeek = limaWeekBounds(ownerDateKey(now));
  const since = new Date(
    (thisWeek?.from ?? now).getTime() - (WEEKS_FOR_AGENTS - 1) * 7 * 24 * 3600 * 1000,
  );
  const rows = await db
    .select({
      id: healthSessions.id,
      startedAt: healthSessions.startedAt,
      endedAt: healthSessions.endedAt,
      routine: healthRoutines.name,
    })
    .from(healthSessions)
    .leftJoin(healthRoutines, eq(healthRoutines.id, healthSessions.routineId))
    .where(
      and(
        isNull(healthSessions.deletedAt),
        isNotNull(healthSessions.endedAt),
        gte(healthSessions.startedAt, since),
      ),
    )
    .orderBy(desc(healthSessions.startedAt));
  const records = await selectNewRecordCounts(
    db,
    rows.map((row) => row.id),
  );
  const perWeek = new Map<string, number>();
  const sessions = rows.map((row) => {
    const day = ownerDateKey(row.startedAt);
    const bounds = limaWeekBounds(day);
    // The Monday of that Lima week (`from` is its 00:00 in Lima, 05:00 UTC).
    const weekStart = bounds ? bounds.from.toISOString().slice(0, 10) : day;
    perWeek.set(weekStart, (perWeek.get(weekStart) ?? 0) + 1);
    return {
      day,
      routine: row.routine,
      minutes: row.endedAt
        ? Math.max(0, Math.round((row.endedAt.getTime() - row.startedAt.getTime()) / 60_000))
        : 0,
      newRecords: records.get(row.id) ?? 0,
    };
  });
  return {
    since: since.toISOString(),
    sessions,
    perWeek: [...perWeek].map(([weekStart, count]) => ({ weekStart, sessions: count })),
  };
}
