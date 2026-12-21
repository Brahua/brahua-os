// A5 (part B) of `agents`: the reminder of a new proposal on a fixed clock. One notice per proposal
// (key `agent_proposal:<id>`), at once outside the quiet hours (22:00–07:00 Lima, decisión autónoma
// para revisar con el owner) and at 07:00 for one left in them; the text names the self-declared
// agent and the title, nothing else. The database side is in tests/integration/agents-reminders.test.ts.
import { beforeEach, describe, expect, test, vi } from "vitest";
import {
  agentsReminderSource,
  inQuietHours,
  proposalDueAt,
} from "@/modules/agents/reminders-source";
import { proposalReminderText } from "@/modules/agents/notify-copy";
import type { ReminderContext } from "@/modules/reminders/contracts";
import { addDaysToKey, limaDayOf, limaInstant } from "@/modules/reminders/slots";

const reads = vi.hoisted(() => ({
  selectProposalsToNotify: vi.fn(),
  selectPendingProposal: vi.fn(),
}));
vi.mock("@/lib/db", () => ({ getDb: () => ({}) }));
vi.mock("@/modules/agents/notify", () => reads);

const ID = "aaaaaaaa-0000-4000-8000-000000000001";
const at = (day: string, time: string) => limaInstant(day, time);

function context(now: Date, enabled = true): ReminderContext {
  const today = limaDayOf(now);
  return {
    now,
    today,
    yesterday: addDaysToKey(today, -1),
    times: { briefing: "07:30", evening: "21:00" },
    enabled: {
      briefing: true,
      payment_eve: true,
      payment_followup: true,
      evening_review: true,
      habit_time: true,
      agent_proposal: enabled,
    },
  };
}

const proposal = (createdAt: Date, title = "Pausar pet-care") => ({
  id: ID,
  agent: "lab" as const,
  title,
  createdAt,
});

beforeEach(() => {
  reads.selectProposalsToNotify.mockReset();
  reads.selectProposalsToNotify.mockResolvedValue([]);
  reads.selectPendingProposal.mockReset();
});

describe("quiet hours (22:00–07:00 Lima)", () => {
  test("the edges", () => {
    expect(inQuietHours(at("2026-12-21", "21:59"))).toBe(false);
    expect(inQuietHours(at("2026-12-21", "22:00"))).toBe(true);
    expect(inQuietHours(at("2026-12-21", "23:59"))).toBe(true);
    expect(inQuietHours(at("2026-12-22", "00:30"))).toBe(true);
    expect(inQuietHours(at("2026-12-22", "06:59"))).toBe(true);
    expect(inQuietHours(at("2026-12-22", "07:00"))).toBe(false);
  });
});

describe("proposalDueAt", () => {
  test("outside the quiet hours: due when it was created", () => {
    const created = at("2026-12-21", "15:10");
    expect(proposalDueAt(created, at("2026-12-21", "15:30"))).toEqual(created);
  });

  test("23:59 waits for 07:00 of the next day; 00:30 for 07:00 of the same day", () => {
    const morning = at("2026-12-22", "07:00");
    expect(proposalDueAt(at("2026-12-21", "23:59"), at("2026-12-22", "07:00"))).toEqual(morning);
    expect(proposalDueAt(at("2026-12-22", "00:30"), at("2026-12-22", "07:00"))).toEqual(morning);
    expect(proposalDueAt(at("2026-12-22", "06:59"), at("2026-12-22", "07:00"))).toEqual(morning);
  });

  test("one left at 21:59 that the quiet hours cut off gets the next morning", () => {
    const created = at("2026-12-21", "21:59");
    expect(proposalDueAt(created, at("2026-12-21", "21:59"))).toEqual(created);
    expect(proposalDueAt(created, at("2026-12-22", "07:00"))).toEqual(at("2026-12-22", "07:00"));
  });
});

describe("agentsReminderSource.candidates", () => {
  test("a daytime window missed by every tick (08:00, nothing until 10:30) comes back at 07:00", async () => {
    const created = at("2026-12-21", "08:00");
    reads.selectProposalsToNotify.mockResolvedValue([proposal(created)]);
    expect(await agentsReminderSource.candidates(context(at("2026-12-21", "10:30")))).toEqual([]);
    const [candidate] = await agentsReminderSource.candidates(context(at("2026-12-22", "07:10")));
    expect(candidate.dueAt).toEqual(at("2026-12-22", "07:00"));
    // Same key as the day's: one already sent is never claimed again (integration test).
    expect(candidate.dedupeKey).toBe(`agent_proposal:${ID}`);
  });

  test("one candidate per proposal, keyed by its id, that says who left what", async () => {
    const now = at("2026-12-21", "15:30");
    reads.selectProposalsToNotify.mockResolvedValue([proposal(at("2026-12-21", "15:10"))]);
    reads.selectPendingProposal.mockResolvedValue({ agent: "lab", title: "Pausar pet-care" });
    const [candidate, ...rest] = await agentsReminderSource.candidates(context(now));
    expect(rest).toEqual([]);
    expect(candidate.kind).toBe("agent_proposal");
    expect(candidate.dedupeKey).toBe(`agent_proposal:${ID}`);
    expect(candidate.dueAt).toEqual(at("2026-12-21", "15:10"));
    expect(await candidate.build({ channel: "push", showAmounts: false })).toBe(
      "Lab dejó una propuesta: Pausar pet-care",
    );
  });

  test("nothing while the quiet hours last (23:59 and 00:30), and nothing is read", async () => {
    for (const now of [at("2026-12-21", "23:59"), at("2026-12-22", "00:30")]) {
      reads.selectProposalsToNotify.mockResolvedValue([proposal(at("2026-12-21", "23:50"))]);
      expect(await agentsReminderSource.candidates(context(now))).toEqual([]);
    }
    expect(reads.selectProposalsToNotify).not.toHaveBeenCalled();
  });

  test("the one left at 23:59 goes out at 07:00 the next morning", async () => {
    reads.selectProposalsToNotify.mockResolvedValue([proposal(at("2026-12-21", "23:59"))]);
    const [candidate] = await agentsReminderSource.candidates(context(at("2026-12-22", "07:00")));
    expect(candidate.dueAt).toEqual(at("2026-12-22", "07:00"));
  });

  test("a window already closed is left out (never recorded as skipped)", async () => {
    reads.selectProposalsToNotify.mockResolvedValue([proposal(at("2026-12-21", "10:00"))]);
    expect(await agentsReminderSource.candidates(context(at("2026-12-21", "12:00")))).toEqual([]);
  });

  test("with the switch off it reads nothing", async () => {
    expect(
      await agentsReminderSource.candidates(context(at("2026-12-21", "15:30"), false)),
    ).toEqual([]);
    expect(reads.selectProposalsToNotify).not.toHaveBeenCalled();
  });

  test("decided, withdrawn or deleted after the candidate: build says nothing", async () => {
    reads.selectProposalsToNotify.mockResolvedValue([proposal(at("2026-12-21", "15:10"))]);
    reads.selectPendingProposal.mockResolvedValue(null);
    const [candidate] = await agentsReminderSource.candidates(context(at("2026-12-21", "15:30")));
    expect(await candidate.build({ channel: "telegram", showAmounts: true })).toBeNull();
  });
});

describe("proposalReminderText", () => {
  const FORBIDDEN = ["racha", "riesgo", "⚠️", "atrasad", "deuda", "vencid", "pierdes", "perdiste"];

  test("names each agent as it is shown", () => {
    expect(proposalReminderText("lab", "A")).toBe("Lab dejó una propuesta: A");
    expect(proposalReminderText("music", "A")).toBe("Music dejó una propuesta: A");
    expect(proposalReminderText("alimentacion", "A")).toBe("Alimentación dejó una propuesta: A");
  });

  test("the title stays on one line, without the spaces around it", () => {
    expect(proposalReminderText("lab", "  Pausar\n  pet-care \t")).toBe(
      "Lab dejó una propuesta: Pausar pet-care",
    );
  });

  test("none of the words a reminder never says", () => {
    const text = proposalReminderText("lab", "Pausar pet-care").toLowerCase();
    for (const word of FORBIDDEN) expect(text).not.toContain(word);
  });
});
