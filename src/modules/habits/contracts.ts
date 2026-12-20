// What `habits` offers other modules (H6, SPEC-habits "Contratos"), server-only. Every read
// checks the owner (redirects to /login without one) and filters with `activeHabit` and
// `ofVisibleHabit` (habits.ts), like the module's own screens:
//
// - getHabitsTodaySummary(now) (for `today`): the habits due today (Lima) and not paused today,
//   in the manual order, with today's state. Three queries whatever the number of habits (the
//   habits with today's log, the logs the streak rules need, the pauses: `selectItems`).
// - getHabitsWeekSummary(weekStart, now) (for `weekly-review`): a week's compliance per habit and
//   its total ("18 de 24"), the rows of the "Semana" view (`selectHabitsWeek`, three queries).
//
// - getHabitsWeekCompleteDays(weekStart, now) (for `weekly-review`): the week's «Días completos»
//   (`selectHabitsWeekCompleteDays`, three queries): a day is complete when every daily or
//   fixed-days habit that defined it is done; the rules are in complete-days.ts.
//
// - getHabitsWeeksOverview(weekStarts, now) (for `weekly-review`'s «Semanas anteriores»): many
//   weeks' «Días completos» and «N de M» at once (`selectHabitsWeeksOverview`, three queries
//   whatever the number of weeks), with the same rules as the two contracts above.
//
// - getHabitsDueToday(now) (for `today`'s pads): the same habits as full `HabitItem`s.
//
// - getHabitDoneDays(habitId, from, to) (for `goals`): a habit's days done in a range, with the
//   rules of the streaks (pauses and not scheduled days out of the count). `selectHabitsDoneDays`
//   reads many goals' habits in three queries; `getHabitOptions` lists the active habits a goal
//   can follow.
//
// - registerHabitSection(section) / renderHabitSections(context) (for `goals`, G3): a module adds a
//   section to a habit's page (the goals that follow it). Idempotent by id; registered by the
//   composition root src/lib/goal-extensions.ts (`ensureGoalExtensions()`, imported by name);
//   `habits` never imports the provider.
//
// - getCheckHabitOptions() / markHabitDoneBySource(tx, habitId, day) / unmarkHabitBySource(tx,
//   habitId, day) (for `health`, E4): the yes/no habits to build a session can mark, and the mark
//   and its «Deshacer» inside the caller's transaction, with the rules of `setHabitDoneById`.
//
// To log from `today`: getHabitsDueToday, then the client component `HabitPad`, the actions of
// log-actions.ts and the hooks `useDayLog`/`useQuantityLog` inside `HabitsScreenWithin` (the
// host's queue, notices and announcer through `ScreenServicesContext`; `areas` only feeds the
// create form, which a pad never opens: `[]` is fine). Link with `habitPath(id)` (routes.ts).
import "server-only";
import { and, eq, gt, inArray, isNotNull, lte, ne, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { requireOwner } from "@/lib/auth";
import { getDb, type Database } from "@/lib/db";
import { ownerDateKey } from "@/lib/time";
import { habitLogs, habits } from "./db/schema";
import { doneDaysIn, type HabitDoneDays } from "./done-days";
import {
  createHabitSectionRegistry,
  type HabitSection,
  type HabitSectionContext,
} from "./habit-extensions";
import { activeHabit, selectItems, selectPauses, visibleHabit, type Tx } from "./habits";
import { selectHabitsWeek, selectLogsInRange } from "./history";
import { completeDaysOf, type HabitsWeekCompleteDays } from "./complete-days";
import { addDays, isLoggableDay, weekStart as mondayOf } from "./schedule";
import type { HabitItem } from "./habit-input";
import { countsAsDone } from "./habit-status";
import {
  buildHabitsTodaySummary,
  habitsDueToday,
  timedHabitsLeft,
  type HabitTodayItem,
  type TimedHabit,
} from "./today-summary";
import { weekCompliance, type StreakHistory } from "./streak";
import { buildHabitsWeekSummary, type HabitsWeekSummary } from "./week-summary";

export type { CompleteDay, HabitsWeekCompleteDays } from "./complete-days";
export type { HabitDoneDays } from "./done-days";
export type { HabitSection, HabitSectionContext } from "./habit-extensions";
export type { HabitTodayArea, HabitTodayItem } from "./today-summary";
export type { HabitWeekSummaryItem, HabitsWeekSummary } from "./week-summary";

/**
 * The summary's habits: active, started by today (Lima's day of `now`), with today's log, in their
 * manual order; then the pure rules keep the ones due today and not paused. Three queries (one
 * without habits). Trusts its caller (see getHabitsTodaySummary).
 */
export async function selectHabitsTodaySummary(db: Database, now: Date): Promise<HabitTodayItem[]> {
  return buildHabitsTodaySummary(await selectHabitsDueToday(db, now), now);
}

/**
 * The habits due today as full `HabitItem`s (what the pads and the logging hooks need), in the
 * manual order. Three queries (one without habits). Trusts its caller (see getHabitsDueToday).
 */
export async function selectHabitsDueToday(db: Database, now: Date): Promise<HabitItem[]> {
  const today = ownerDateKey(now);
  // A prefilter (the rules below check the start date again): no history read for habits that
  // haven't started.
  const started = and(activeHabit, lte(habits.startDate, today)) as SQL;
  return habitsDueToday(await selectItems(db, today, started), now);
}

/**
 * For `today`: the habits due today (Lima) and not paused today, in their manual order, with
 * today's quantity, whether today is met, the week ("X veces por semana") and the streak. Checks
 * the owner like the other queries (redirects to /login without one).
 */
export async function getHabitsTodaySummary(now: Date): Promise<HabitTodayItem[]> {
  await requireOwner();
  return selectHabitsTodaySummary(getDb(), now);
}

/**
 * For `today`'s pads: the same habits as `getHabitsTodaySummary`, as the `HabitItem`s that
 * `HabitPad`, `useDayLog` and `useQuantityLog` take (inside `HabitsScreenWithin`). A board that
 * shows pads reads this one instead of the summary (one read, not two). Checks the owner.
 */
export async function getHabitsDueToday(now: Date): Promise<HabitItem[]> {
  await requireOwner();
  return selectHabitsDueToday(getDb(), now);
}

const day = z.iso.date();

/**
 * A week's summary (the week of `weekStart`, any day of it) as of `now`. A week after the current
 * one, or before the first active habit started, has no habits: it is empty (never another week's
 * numbers). Trusts its caller (see getHabitsWeekSummary).
 */
export async function selectHabitsWeekSummary(
  db: Database,
  weekStart: string,
  now: Date,
): Promise<HabitsWeekSummary> {
  if (!day.safeParse(weekStart).success) {
    throw new RangeError("weekStart must be a day as YYYY-MM-DD");
  }
  const monday = mondayOf(weekStart);
  const today = ownerDateKey(now);
  // A week still to come: nothing to read.
  if (monday > mondayOf(today)) return buildHabitsWeekSummary(monday, []);
  const week = await selectHabitsWeek(db, today, monday);
  // `selectHabitsWeek` clamps the week like "Semana"'s `?semana=` (to the first week of the
  // active habits): another week came back, so this one has no habits. Say nothing for it.
  if (week.monday !== monday) return buildHabitsWeekSummary(monday, []);
  return buildHabitsWeekSummary(monday, week.rows);
}

/**
 * For `weekly-review`: each active habit's compliance in the week of `weekStart` (any day of it;
 * the summary names its Monday) and the total ("18 de 24"), with the rules of the "Semana" view
 * (SPEC-habits "Rachas y cumplimiento"). The current week counts up to today. Checks the owner.
 */
export async function getHabitsWeekSummary(
  weekStart: string,
  now: Date = new Date(),
): Promise<HabitsWeekSummary> {
  await requireOwner();
  return selectHabitsWeekSummary(getDb(), weekStart, now);
}

/**
 * The «Días completos» of the week of `weekStart` (any day of it; the result names its Monday) as
 * of `now`. The habits that define a day are the active ones (neither archived nor deleted),
 * started, daily or on fixed days, not paused that day: «X por semana» habits don't (see
 * `definesDay`). Days still to come, and weeks before any habit started, have no habits and so no
 * complete days. Three queries (one without habits), whatever the number of habits. Trusts its
 * caller (see getHabitsWeekCompleteDays).
 */
export async function selectHabitsWeekCompleteDays(
  db: Database,
  weekStart: string,
  now: Date,
): Promise<HabitsWeekCompleteDays> {
  if (!day.safeParse(weekStart).success) {
    throw new RangeError("weekStart must be a day as YYYY-MM-DD");
  }
  const monday = mondayOf(weekStart);
  const today = ownerDateKey(now);
  const sunday = addDays(monday, 6);
  // A week still to come: nothing to read.
  if (monday > today) return completeDaysOf(monday, [], today);
  const rows = await db
    .select({
      id: habits.id,
      kind: habits.kind,
      frequency: habits.frequency,
      weeklyTarget: habits.weeklyTarget,
      weekdays: habits.weekdays,
      startDate: habits.startDate,
    })
    .from(habits)
    .where(and(activeHabit, ne(habits.frequency, "weekly_count"), lte(habits.startDate, sunday)));
  if (rows.length === 0) return completeDaysOf(monday, [], today);
  const ids = rows.map((row) => row.id);
  // One after the other, like selectItems (a transaction shares one connection).
  const logs = await selectLogsInRange(db, ids, {
    from: monday,
    to: sunday < today ? sunday : today,
  });
  const pauses = await selectPauses(db, ids);
  return completeDaysOf(
    monday,
    rows.map(({ id, ...rules }) => ({
      rules,
      history: {
        logs: new Map(
          (logs.get(id) ?? []).map((log) => [
            log.day,
            { quantity: log.quantity, target: log.target },
          ]),
        ),
        pauses: pauses.get(id) ?? [],
      },
    })),
    today,
  );
}

/**
 * For `weekly-review`: the week's «Días completos» (`{ days, completeDays }`): a day counts when
 * EVERY habit that was due that day (active, started, not paused) was done; a day with no habit
 * due is neither complete nor missed. The current week counts only the days that already went by
 * and today only once complete. Checks the owner.
 */
export async function getHabitsWeekCompleteDays(
  weekStart: string,
  now: Date = new Date(),
): Promise<HabitsWeekCompleteDays> {
  await requireOwner();
  return selectHabitsWeekCompleteDays(getDb(), weekStart, now);
}

/** One week of `getHabitsWeeksOverview`: the two numbers «Semanas anteriores» shows. */
export type HabitsWeekOverview = {
  /** The Monday of the week. */
  weekStart: string;
  /** «Días completos»: the same number as `getHabitsWeekCompleteDays(...).completeDays`. */
  completeDays: number;
  /** «18 de 24»: the same numbers as `getHabitsWeekSummary(...).total`. */
  done: number;
  expected: number;
};

/**
 * Many weeks at once (`weekStarts`: any day of each; the result keeps their order and names each
 * Monday): the «Días completos» and the compliance total of each, as of `now`. For the history of
 * the review, so twelve weeks cost the same three queries as one: the active habits that had
 * started by the last Sunday, their logs over the whole range and their pauses; then each week is
 * the pure rules of `getHabitsWeekCompleteDays` and `getHabitsWeekSummary` over that data. Weeks
 * still to come, and weeks before any habit started, are zeros. Trusts its caller (see
 * getHabitsWeeksOverview).
 */
export async function selectHabitsWeeksOverview(
  db: Database,
  weekStarts: readonly string[],
  now: Date,
): Promise<HabitsWeekOverview[]> {
  for (const value of weekStarts) {
    if (!day.safeParse(value).success) {
      throw new RangeError("weekStart must be a day as YYYY-MM-DD");
    }
  }
  if (weekStarts.length === 0) return [];
  const mondays = weekStarts.map(mondayOf);
  const today = ownerDateKey(now);
  const empty = (monday: string): HabitsWeekOverview => ({
    weekStart: monday,
    completeDays: 0,
    done: 0,
    expected: 0,
  });
  const first = mondays.reduce((min, monday) => (monday < min ? monday : min));
  const lastSunday = addDays(
    mondays.reduce((max, monday) => (monday > max ? monday : max)),
    6,
  );
  // Everything is still to come: nothing to read.
  if (first > today) return mondays.map(empty);
  const rows = await db
    .select({
      id: habits.id,
      kind: habits.kind,
      frequency: habits.frequency,
      weeklyTarget: habits.weeklyTarget,
      weekdays: habits.weekdays,
      startDate: habits.startDate,
    })
    .from(habits)
    .where(and(activeHabit, lte(habits.startDate, lastSunday)));
  if (rows.length === 0) return mondays.map(empty);
  const ids = rows.map((row) => row.id);
  // One after the other, like selectItems (a transaction shares one connection).
  const logs = await selectLogsInRange(db, ids, {
    from: first,
    to: lastSunday < today ? lastSunday : today,
  });
  const pauses = await selectPauses(db, ids);
  const habitsOf = rows.map(({ id, ...rules }) => {
    const history: StreakHistory = {
      logs: new Map(
        (logs.get(id) ?? []).map((log) => [
          log.day,
          { quantity: log.quantity, target: log.target },
        ]),
      ),
      pauses: pauses.get(id) ?? [],
    };
    return { rules, history };
  });
  const currentMonday = mondayOf(today);
  return mondays.map((monday) => {
    if (monday > currentMonday) return empty(monday);
    const sunday = addDays(monday, 6);
    const started = habitsOf.filter(({ rules }) => rules.startDate <= sunday);
    const total = started.reduce(
      (sum, { rules, history }) => {
        const compliance = weekCompliance(rules, history, monday, today);
        return { done: sum.done + compliance.done, expected: sum.expected + compliance.expected };
      },
      { done: 0, expected: 0 },
    );
    return {
      weekStart: monday,
      completeDays: completeDaysOf(monday, started, today).completeDays,
      ...total,
    };
  });
}

/**
 * For `weekly-review` (the history «Semanas anteriores»): the «Días completos» and «N de M» of
 * several weeks in one go (see `selectHabitsWeeksOverview`). Checks the owner.
 */
export async function getHabitsWeeksOverview(
  weekStarts: readonly string[],
  now: Date = new Date(),
): Promise<HabitsWeekOverview[]> {
  await requireOwner();
  return selectHabitsWeeksOverview(getDb(), weekStarts, now);
}

export type { TimedHabit } from "./today-summary";

/**
 * For `reminders` (R4, the `habit_time` reminder): the habits with a reminder time that are due on
 * the Lima day of `at`, started, active (neither archived nor deleted), not paused that day and
 * not met yet (`countsAsDone`: the day's quantity reached its target, or the week's quota is met
 * for "X veces por semana"), in the manual order. A habit to avoid never has a time. One query
 * when no habit has a time (the filter is in SQL), else the usual three. Trusts its caller (the
 * tick has no session).
 */
export async function selectTimedHabitsLeft(db: Database, at: Date): Promise<TimedHabit[]> {
  const today = ownerDateKey(at);
  const where = and(
    activeHabit,
    lte(habits.startDate, today),
    isNotNull(habits.reminderTime),
  ) as SQL;
  return timedHabitsLeft(await selectItems(db, today, where), at);
}

// ── Days done, for `goals` (SPEC-goals "Contratos") ──────────────────────────────────────────

/** A day range, both days included (Lima days, YYYY-MM-DD). */
export type DoneDaysRange = { from: string; to: string };

/** What a goal reads of its habit: the days done, the days expected and the habit's name. */
export type HabitDoneDaysReading = HabitDoneDays & { name: string };

/**
 * The days done of several habits, each over its own range (a goal's period): one answer per
 * request, in order, or null when the habit doesn't exist or is deleted (archived ones answer: a
 * goal keeps reading its history). Counted up to Lima's day of `now`. Always three queries (the
 * habits, their logs over the widest range, their pauses), whatever the number of requests.
 * Trusts its caller (see getHabitDoneDays).
 */
export async function selectHabitsDoneDays(
  db: Database | Tx,
  requests: readonly ({ habitId: string } & DoneDaysRange)[],
  now: Date,
): Promise<(HabitDoneDaysReading | null)[]> {
  if (requests.length === 0) return [];
  const today = ownerDateKey(now);
  const ids = [...new Set(requests.map((request) => request.habitId))];
  const rows = await db
    .select({
      id: habits.id,
      name: habits.name,
      kind: habits.kind,
      frequency: habits.frequency,
      weeklyTarget: habits.weeklyTarget,
      weekdays: habits.weekdays,
      startDate: habits.startDate,
    })
    .from(habits)
    .where(and(inArray(habits.id, ids), visibleHabit));
  const found = new Map(rows.map((row) => [row.id, row]));
  const wanted = requests.filter((request) => found.has(request.habitId));
  if (wanted.length === 0) return requests.map(() => null);
  const widest = {
    from: wanted.reduce((min, { from }) => (from < min ? from : min), wanted[0].from),
    to: wanted.reduce((max, { to }) => (to > max ? to : max), wanted[0].to),
  };
  const foundIds = [...found.keys()];
  // One after the other: a transaction shares one connection.
  const logs = await selectLogsInRange(db, foundIds, {
    from: widest.from,
    to: widest.to < today ? widest.to : today,
  });
  const pauses = await selectPauses(db, foundIds);
  return requests.map((request) => {
    const habit = found.get(request.habitId);
    if (!habit) return null;
    const history = {
      logs: new Map(
        (logs.get(habit.id) ?? []).map((log) => [
          log.day,
          { quantity: log.quantity, target: log.target },
        ]),
      ),
      pauses: pauses.get(habit.id) ?? [],
    };
    return { name: habit.name, ...doneDaysIn(habit, history, request, today) };
  });
}

/**
 * For `goals`: the days a habit was done between `from` and `to` (both included, Lima days) and
 * the days expected of it, with the streaks' rules: pauses and days the habit isn't scheduled are
 * out of the count; "X por semana" counts each logged day; today counts as it goes. Null when
 * the habit doesn't exist or is deleted. Checks the owner (redirects to /login without one).
 */
export async function getHabitDoneDays(
  habitId: string,
  from: string,
  to: string,
  now: Date = new Date(),
): Promise<HabitDoneDays | null> {
  await requireOwner();
  const [reading] = await selectHabitsDoneDays(getDb(), [{ habitId, from, to }], now);
  return reading ? { done: reading.done, expected: reading.expected } : null;
}

/** A habit a goal can follow. */
export type HabitOption = { id: string; name: string };

/**
 * The habits a goal can follow: active (neither archived nor deleted), in their manual order.
 * Trusts its caller (see getHabitOptions).
 */
export async function selectHabitOptions(db: Database | Tx): Promise<HabitOption[]> {
  return db
    .select({ id: habits.id, name: habits.name })
    .from(habits)
    .where(activeHabit)
    .orderBy(habits.sortOrder, habits.id);
}

/** For `goals`' form: the habits a goal can follow. Checks the owner. */
export async function getHabitOptions(): Promise<HabitOption[]> {
  await requireOwner();
  return selectHabitOptions(getDb());
}

/**
 * Whether each habit of `ids` can be followed by a goal: `"active"` (not archived, not deleted),
 * `"archived"` (visible, kept for a goal that already follows it) or missing from the map when it
 * doesn't exist or is deleted. One query. Trusts its caller.
 */
export async function selectHabitAvailability(
  db: Database | Tx,
  ids: readonly string[],
): Promise<Map<string, "active" | "archived">> {
  if (ids.length === 0) return new Map();
  const rows = await db
    .select({ id: habits.id, archivedAt: habits.archivedAt })
    .from(habits)
    .where(and(inArray(habits.id, [...ids]), visibleHabit));
  return new Map(rows.map((row) => [row.id, row.archivedAt === null ? "active" : "archived"]));
}

// ── Sections of a habit's page (G3 of `goals`) ───────────────────────────────────────────────

const sections = createHabitSectionRegistry();

/**
 * Adds a section to every habit's page (by id: registering it again replaces it, so a module that
 * is evaluated twice never shows twice). Called by the composition root (`ensureGoalExtensions()`).
 * Returns a function that removes it (tests).
 */
export function registerHabitSection(section: HabitSection): () => void {
  return sections.register(section);
}

/** The registered sections rendered for one habit (the page checked the owner first). */
export function renderHabitSections(
  context: HabitSectionContext,
): Promise<{ id: string; node: React.ReactNode }[]> {
  return sections.render(context);
}

// ── Marked by another module (E4 of `health`, SPEC-health "Hábito enlazado") ─────────────────

/** A habit another module can mark done: a yes/no habit to build. */
export type CheckHabitOption = { id: string; name: string };

/**
 * The habits another module can mark done: active (neither archived nor deleted), yes/no
 * (`check`) and to build, in their manual order (the list on /habits). Trusts its caller (see
 * getCheckHabitOptions).
 */
export async function selectCheckHabitOptions(db: Database | Tx): Promise<CheckHabitOption[]> {
  return db
    .select({ id: habits.id, name: habits.name })
    .from(habits)
    .where(and(activeHabit, eq(habits.measure, "check"), eq(habits.kind, "build")))
    .orderBy(habits.sortOrder, habits.id);
}

/** For `health`'s settings: the habits a finished session can mark. Checks the owner. */
export async function getCheckHabitOptions(): Promise<CheckHabitOption[]> {
  await requireOwner();
  return selectCheckHabitOptions(getDb());
}

/**
 * What `markHabitDoneBySource` did: marked it (with the habit's name and the log's `updated_at`
 * right after, to the millisecond: what `unmarkHabitBySource` checks), it was already done, or it
 * can't be marked.
 */
export type HabitSourceMark =
  { result: "marked"; name: string; markAt: Date } | { result: "already" | "unavailable" };

/**
 * The habit as a source may mark it on `day`, read FOR SHARE (an archive or a delete at the same
 * time waits): visible, not archived, a yes/no habit to build, and the day within the logging
 * window (today and the 7 before, from its start date: `setHabitDoneById`'s rules). Null when not.
 */
async function markableHabit(tx: Tx, habitId: string, day: string, today: string) {
  const [habit] = await tx
    .select({
      name: habits.name,
      measure: habits.measure,
      kind: habits.kind,
      goal: habits.goal,
      startDate: habits.startDate,
      archivedAt: habits.archivedAt,
    })
    .from(habits)
    .where(and(eq(habits.id, habitId), visibleHabit))
    .for("share");
  if (!habit || habit.archivedAt !== null) return null;
  if (habit.measure !== "check" || habit.kind !== "build") return null;
  if (!isLoggableDay(day, today, habit.startDate)) return null;
  return habit;
}

/** The log's stamp when a source marks it: to the millisecond, so it round-trips through JS. */
const markStamp = sql`date_trunc('milliseconds', now())`;

/**
 * For `health` (a finished session marks its linked habit): marks a yes/no habit done on `day`
 * (Lima, YYYY-MM-DD) inside the caller's transaction `tx`, with the rules of `setHabitDoneById`
 * (archived, deleted, another measure or a day out of the window: `"unavailable"`). A day already
 * done changes nothing (`"already"`): the caller remembers only its own marks. One upsert on
 * (habit_id, day), like the habits' own screens (they take no advisory lock either). `now` gives
 * Lima's today for the window (the caller passes its database clock). Every write of a log stamps
 * `updated_at` with `now()` (habits.ts, quantity.ts, `$onUpdate`), so the stamp returned here
 * changes as soon as anything else touches that day. Trusts its caller (the session's action
 * checked the owner).
 */
export async function markHabitDoneBySource(
  tx: Tx,
  habitId: string,
  day: string,
  now: Date,
): Promise<HabitSourceMark> {
  const habit = await markableHabit(tx, habitId, day, ownerDateKey(now));
  if (!habit) return { result: "unavailable" };
  const [changed] = await tx
    .insert(habitLogs)
    .values({ habitId, day, quantity: 1, target: habit.goal, updatedAt: markStamp })
    .onConflictDoUpdate({
      target: [habitLogs.habitId, habitLogs.day],
      set: { quantity: 1, updatedAt: markStamp },
      setWhere: eq(habitLogs.quantity, 0),
    })
    .returning({ updatedAt: habitLogs.updatedAt });
  if (!changed) return { result: "already" };
  return { result: "marked", name: habit.name, markAt: changed.updatedAt };
}

/**
 * The «Deshacer» of `markHabitDoneBySource`: unmarks the day (quantity back to 0; rows are never
 * deleted) only while the log is exactly as that mark left it (still done, and `updated_at` is
 * still `markAt`: an unmark and a re-mark by hand in between leave it alone) and the habit can
 * still be logged that day (the same rules; `now` is the caller's database clock). Returns whether
 * it changed something. Trusts its caller.
 */
export async function unmarkHabitBySource(
  tx: Tx,
  habitId: string,
  day: string,
  markAt: Date,
  now: Date,
): Promise<boolean> {
  const habit = await markableHabit(tx, habitId, day, ownerDateKey(now));
  if (!habit) return false;
  const changed = await tx
    .update(habitLogs)
    .set({ quantity: 0, updatedAt: sql`now()` })
    .where(
      and(
        eq(habitLogs.habitId, habitId),
        eq(habitLogs.day, day),
        gt(habitLogs.quantity, 0),
        eq(habitLogs.updatedAt, markAt),
      ),
    )
    .returning({ habitId: habitLogs.habitId });
  return changed.length > 0;
}

/**
 * For `health`'s Hoy card: whether the habit `habitId` is one a source can mark (a yes/no habit to
 * build, active), due today (Lima's day of `now`: started, scheduled and not paused, like the pads)
 * and doesn't count as done yet (a day done, or a weekly quota already met). False for a habit
 * that doesn't exist, is archived or deleted. The usual three queries for one habit. Trusts its
 * caller.
 */
export async function selectCheckHabitOpenToday(
  db: Database | Tx,
  habitId: string,
  now: Date,
): Promise<boolean> {
  const today = ownerDateKey(now);
  const where = and(
    activeHabit,
    eq(habits.id, habitId),
    eq(habits.measure, "check"),
    eq(habits.kind, "build"),
    lte(habits.startDate, today),
  ) as SQL;
  const [habit] = habitsDueToday(await selectItems(db, today, where), now);
  return habit !== undefined && !countsAsDone(habit);
}

// --- Reads for the owner's agents (SPEC-agents, A3) --------------------------------------------
// Trusts its caller (the MCP route checks the agent's token).

/** The active habits with their compliance over the last 4 weeks, and each week's total. */
export type HabitsForAgents = {
  /** From the Monday 3 weeks back to today (YYYY-MM-DD, Lima). */
  from: string;
  to: string;
  habits: { id: string; name: string; done: number; expected: number }[];
  weeks: HabitsWeekOverview[];
};

/** The compliance of the active habits over the last 4 weeks (this one included), as of `now`. */
export async function selectHabitsForAgents(db: Database, now: Date): Promise<HabitsForAgents> {
  const to = ownerDateKey(now);
  const thisMonday = mondayOf(to);
  const mondays = [21, 14, 7, 0].map((days) => addDays(thisMonday, -days));
  const from = mondays[0];
  const options = await selectHabitOptions(db);
  const [readings, weeks] = await Promise.all([
    selectHabitsDoneDays(
      db,
      options.map((habit) => ({ habitId: habit.id, from, to })),
      now,
    ),
    selectHabitsWeeksOverview(db, mondays, now),
  ]);
  return {
    from,
    to,
    habits: options.map((habit, index) => ({
      id: habit.id,
      name: habit.name,
      done: readings[index]?.done ?? 0,
      expected: readings[index]?.expected ?? 0,
    })),
    weeks,
  };
}
