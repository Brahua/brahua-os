// The reminder source of `agents` (SPEC-agents v1.1 "Avisos", A5 part B). Registered by the
// composition root src/lib/reminder-sources.ts (imported by name there); `reminders` never imports
// it and this file imports nothing of `reminders` but its contracts.
//
// - `agent_proposal`: «Lab dejó una propuesta: <título>», ONE notice per proposal and channel
//   (dedupe key `agent_proposal:<id>`; the engine claims it before building). The agent's name is
//   self-declared: display only.
// - Quiet hours 22:00–07:00 Lima (decisión autónoma para revisar con el owner; `reminders` had no
//   such rule): while they last the source returns nothing, so nothing is claimed. A proposal left
//   in them is due at the 07:00 that ends them (23:59 → 07:00 the next day, 00:30 → 07:00 the same
//   day). One left in the day whose 2 h window the quiet hours cut off gets that same morning slot
//   with the SAME key, so it goes out once at most (a key already sent is never claimed again).
// - Not day-bound: the due instant may fall on the next Lima day; past its 2 h window the notice is
//   dropped without a row (Hoy's card still shows the proposal).
// - `build` re-reads the proposal after the claim: one decided, withdrawn or deleted meanwhile says
//   nothing (the engine records it `skipped`/`empty`).
import "server-only";
import { getDb } from "@/lib/db";
import {
  addDaysToKey,
  limaDayOf,
  limaInstant,
  windowState,
  type ReminderCandidate,
  type ReminderSource,
} from "@/modules/reminders/contracts";
import { selectPendingProposal, selectProposalsToNotify } from "./notify";
import { proposalReminderText } from "./notify-copy";

export const QUIET_HOURS_START = "22:00";
export const QUIET_HOURS_END = "07:00";

/** How far back the source looks: the longest wait (a 07:00 proposal cut off by the night) + 2 h. */
const LOOKBACK_MS = 36 * 60 * 60 * 1000;

/** Whether `instant` falls in the quiet hours [22:00, 07:00) Lima. */
export function inQuietHours(instant: Date): boolean {
  const day = limaDayOf(instant);
  return (
    instant < limaInstant(day, QUIET_HOURS_END) || instant >= limaInstant(day, QUIET_HOURS_START)
  );
}

/** The 07:00 that ends the quiet hours `instant` falls in (or the next ones). */
function nextQuietEnd(instant: Date): Date {
  const day = limaDayOf(instant);
  const sameDay = limaInstant(day, QUIET_HOURS_END);
  return instant < sameDay ? sameDay : limaInstant(addDaysToKey(day, 1), QUIET_HOURS_END);
}

/**
 * When the notice of a proposal created at `createdAt` is due, seen at `now`: its creation outside
 * the quiet hours; the morning that ends them when it was created in them, or when they started
 * before it could go out.
 */
export function proposalDueAt(createdAt: Date, now: Date): Date {
  if (inQuietHours(createdAt)) return nextQuietEnd(createdAt);
  const quietStart = limaInstant(limaDayOf(createdAt), QUIET_HOURS_START);
  return now < quietStart ? createdAt : nextQuietEnd(quietStart);
}

export const agentsReminderSource: ReminderSource = {
  id: "agents",

  async candidates(ctx) {
    const { now } = ctx;
    if (!ctx.enabled.agent_proposal || inQuietHours(now)) return [];
    const proposals = await selectProposalsToNotify(getDb(), new Date(now.getTime() - LOOKBACK_MS));
    const out: ReminderCandidate[] = [];
    for (const proposal of proposals) {
      const dueAt = proposalDueAt(proposal.createdAt, now);
      // A window already closed is not worth a row.
      if (windowState(dueAt, now) !== "open") continue;
      out.push({
        kind: "agent_proposal",
        dedupeKey: `agent_proposal:${proposal.id}`,
        dueAt,
        build: async () => {
          const current = await selectPendingProposal(getDb(), proposal.id);
          return current ? proposalReminderText(current.agent, current.title) : null;
        },
      });
    }
    return out;
  },
};
