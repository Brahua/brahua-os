// SPEC-agents A5: the /agents decision actions validate their input, decide only what the data
// layer still finds pending, and undo only the exact decision they made. ownerAction is reduced to
// its Zod parse (its owner check has its own tests); the data layer is mocked here and tested over
// the database in tests/integration/agents-decisions.test.ts.
import { revalidatePath } from "next/cache";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { PROPOSAL_NOTE_MAX_LENGTH } from "@/modules/agents/agents-constants";
import { AGENTS_PAGE_COPY } from "@/modules/agents/agents-copy";
import { decideProposal, undoDecision } from "@/modules/agents/decisions";
import { decideProposalAction, undoProposalDecisionAction } from "@/modules/agents/inbox-actions";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
const DB = vi.hoisted(() => ({ fake: "db" }));
vi.mock("@/lib/db", () => ({ getDb: () => DB }));
vi.mock("@/lib/owner-action", () => ({
  ownerAction:
    (
      schema: { safeParse: (input: unknown) => { success: boolean; data?: unknown } },
      handler: (data: unknown, session: unknown) => unknown,
    ) =>
    async (input: unknown) => {
      const parsed = schema.safeParse(input);
      return parsed.success
        ? handler(parsed.data, { user: { id: "owner-1" } })
        : { ok: false, error: "invalid" };
    },
}));
vi.mock("@/modules/agents/decisions", () => ({ decideProposal: vi.fn(), undoDecision: vi.fn() }));

const ID = "0b7f3c1e-2a4d-4c5e-9f60-718293a4b5c6";
const STAMP = { id: ID, decision: "approved" as const, decidedAt: new Date().toISOString() };

beforeEach(() => {
  vi.mocked(decideProposal).mockReset();
  vi.mocked(undoDecision).mockReset();
  vi.mocked(revalidatePath).mockReset();
});

describe("decideProposalAction", () => {
  test("approves with a trimmed note, stamped now, and refreshes /agents and Hoy", async () => {
    vi.mocked(decideProposal).mockResolvedValue(STAMP);
    const before = Date.now();

    const result = await decideProposalAction({ id: ID, decision: "approved", note: "  dale  " });

    expect(result).toEqual({ ok: true, data: STAMP });
    const [db, data, now] = vi.mocked(decideProposal).mock.calls[0];
    expect(db).toBe(DB);
    expect(data).toEqual({ id: ID, decision: "approved", note: "dale" });
    expect(now.getTime()).toBeGreaterThanOrEqual(before);
    expect(revalidatePath).toHaveBeenCalledWith("/agents");
    expect(revalidatePath).toHaveBeenCalledWith("/");
  });

  test.each([
    ["missing", undefined],
    ["null", null],
    ["empty", ""],
    ["only spaces", "   \n "],
  ])("a %s note is stored as none", async (_case, note) => {
    vi.mocked(decideProposal).mockResolvedValue({ ...STAMP, decision: "rejected" });
    await decideProposalAction({ id: ID, decision: "rejected", note });
    expect(vi.mocked(decideProposal).mock.calls[0][1]).toEqual({
      id: ID,
      decision: "rejected",
      note: null,
    });
  });

  test("a note of exactly the limit (counted in characters, not UTF-16 units) passes", async () => {
    vi.mocked(decideProposal).mockResolvedValue(STAMP);
    const note = "🙂".repeat(PROPOSAL_NOTE_MAX_LENGTH);
    expect((await decideProposalAction({ id: ID, decision: "approved", note })).ok).toBe(true);
  });

  test.each([
    ["an unknown decision", { id: ID, decision: "withdrawn" }],
    ["a pending decision", { id: ID, decision: "pending" }],
    ["an id that is not a uuid", { id: "abc", decision: "approved" }],
    ["no id", { decision: "approved" }],
    ["a note too long", { id: ID, decision: "approved", note: "x".repeat(1001) }],
    ["a note with NUL", { id: ID, decision: "approved", note: "a\u0000b" }],
    ["a note with a bidi override", { id: ID, decision: "approved", note: "a\u202Eb" }],
    ["a note that is not text", { id: ID, decision: "approved", note: 42 }],
  ])("refuses %s without touching anything", async (_case, input) => {
    expect((await decideProposalAction(input)).ok).toBe(false);
    expect(decideProposal).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  test("a proposal no longer pending (withdrawn, decided or deleted) says so", async () => {
    vi.mocked(decideProposal).mockResolvedValue(null);
    expect(await decideProposalAction({ id: ID, decision: "approved" })).toEqual({
      ok: false,
      error: AGENTS_PAGE_COPY.notPending,
    });
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});

describe("undoProposalDecisionAction", () => {
  test("reverts the exact decision it carries", async () => {
    vi.mocked(undoDecision).mockResolvedValue(true);
    expect(await undoProposalDecisionAction(STAMP)).toEqual({ ok: true, data: null });
    expect(vi.mocked(undoDecision).mock.calls[0][1]).toEqual(STAMP);
    expect(revalidatePath).toHaveBeenCalledWith("/agents");
  });

  test("says «cambió mientras tanto» when the row no longer holds that decision", async () => {
    vi.mocked(undoDecision).mockResolvedValue(false);
    expect(await undoProposalDecisionAction(STAMP)).toEqual({
      ok: false,
      error: AGENTS_PAGE_COPY.changedMeanwhile,
    });
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  test("refuses an undo more than 24 h after the decision, without touching anything", async () => {
    const decidedAt = new Date(Date.now() - 24 * 60 * 60 * 1000 - 1000).toISOString();
    expect(await undoProposalDecisionAction({ ...STAMP, decidedAt })).toEqual({
      ok: false,
      error: AGENTS_PAGE_COPY.undoExpired,
    });
    expect(undoDecision).not.toHaveBeenCalled();
  });

  test.each([
    ["no stamp", { id: ID, decision: "approved" }],
    ["a stamp that is not a date", { ...STAMP, decidedAt: "ayer" }],
    ["a withdrawal", { ...STAMP, decision: "withdrawn" }],
    ["a bad id", { ...STAMP, id: "x" }],
  ])("refuses %s", async (_case, input) => {
    expect((await undoProposalDecisionAction(input)).ok).toBe(false);
    expect(undoDecision).not.toHaveBeenCalled();
  });
});
