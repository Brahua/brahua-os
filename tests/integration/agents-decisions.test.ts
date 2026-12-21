// SPEC-agents A5: the owner's decisions over the real database. One UPDATE per decision guarded by
// the state it expects: two decisions at once can't both win, and an undo reverts only the exact
// decision it carries. The agent reads the decision back through selectMyProposals
// (list_my_proposals).
import { eq } from "drizzle-orm";
import { describe, expect, test, vi } from "vitest";
import { agentProposals, agentStatus } from "@/modules/agents/db/schema";
import { decideProposal, readAgentsPage, undoDecision } from "@/modules/agents/decisions";
import { selectMyProposals } from "@/modules/agents/proposals";
import { testDb } from "./test-db";

vi.mock("server-only", () => ({}));

const CLIENT = "https://agents.example/lab/client.json";
const NOW = new Date("2026-12-21T15:00:00.123Z");

async function insertProposal(overrides: Partial<typeof agentProposals.$inferInsert> = {}) {
  const [row] = await testDb
    .insert(agentProposals)
    .values({
      agentClientId: CLIENT,
      agent: "lab",
      title: "Pausar pet-care",
      body: "contexto",
      recommendation: "hacerlo",
      ...overrides,
    })
    .returning({ id: agentProposals.id });
  return row.id;
}

const read = async (id: string) =>
  (await testDb.select().from(agentProposals).where(eq(agentProposals.id, id)))[0];

describe("decideProposal", () => {
  test("approves a pending proposal with the note and the request's now; the agent reads it", async () => {
    const id = await insertProposal();

    const stamp = await decideProposal(testDb, { id, decision: "approved", note: "dale" }, NOW);

    expect(stamp).toEqual({ id, decision: "approved", decidedAt: NOW.toISOString() });
    const row = await read(id);
    expect(row.status).toBe("approved");
    expect(row.ownerNote).toBe("dale");
    expect(row.decidedAt?.toISOString()).toBe(NOW.toISOString());
    const [mine] = await selectMyProposals(
      testDb,
      { clientId: CLIENT, agent: "lab" },
      { limit: 20 },
    );
    expect(mine).toMatchObject({ id, status: "approved", ownerNote: "dale" });
  });

  test("rejects without a note", async () => {
    const id = await insertProposal();
    expect(await decideProposal(testDb, { id, decision: "rejected", note: null }, NOW)).not.toBe(
      null,
    );
    expect(await read(id)).toMatchObject({ status: "rejected", ownerNote: null });
  });

  test.each([
    ["withdrawn", { status: "withdrawn" as const }],
    ["already approved", { status: "approved" as const, decidedAt: new Date() }],
    ["deleted", { deletedAt: new Date() }],
  ])("refuses a proposal that is %s and leaves it as it was", async (_case, overrides) => {
    const id = await insertProposal(overrides);
    const before = await read(id);
    expect(await decideProposal(testDb, { id, decision: "rejected", note: "no" }, NOW)).toBe(null);
    expect(await read(id)).toEqual(before);
  });

  test("refuses an id that does not exist", async () => {
    expect(
      await decideProposal(
        testDb,
        { id: "0b7f3c1e-2a4d-4c5e-9f60-718293a4b5c6", decision: "approved", note: null },
        NOW,
      ),
    ).toBe(null);
  });

  test("two decisions at once: exactly one wins (positive control: two proposals both decide)", async () => {
    const id = await insertProposal();
    const results = await Promise.all([
      decideProposal(testDb, { id, decision: "approved", note: "sí" }, NOW),
      decideProposal(testDb, { id, decision: "rejected", note: "no" }, NOW),
    ]);
    expect(results.filter((result) => result !== null)).toHaveLength(1);
    const winner = results.find((result) => result !== null)!;
    expect((await read(id)).status).toBe(winner.decision);

    const [a, b] = [await insertProposal(), await insertProposal({ title: "Otra" })];
    const both = await Promise.all([
      decideProposal(testDb, { id: a, decision: "approved", note: null }, NOW),
      decideProposal(testDb, { id: b, decision: "rejected", note: null }, NOW),
    ]);
    expect(both.every((result) => result !== null)).toBe(true);
  });
});

describe("undoDecision", () => {
  test("puts the exact decision back to pending, without note or date", async () => {
    const id = await insertProposal();
    const stamp = (await decideProposal(testDb, { id, decision: "approved", note: "x" }, NOW))!;

    expect(await undoDecision(testDb, stamp, new Date())).toBe(true);
    expect(await read(id)).toMatchObject({ status: "pending", ownerNote: null, decidedAt: null });
  });

  test("does nothing once the row changed: decided again after an undo, or deleted", async () => {
    const id = await insertProposal();
    const first = (await decideProposal(testDb, { id, decision: "approved", note: null }, NOW))!;
    expect(await undoDecision(testDb, first, new Date())).toBe(true);
    const later = new Date(NOW.getTime() + 60_000);
    await decideProposal(testDb, { id, decision: "approved", note: "otra vez" }, later);

    // The stale undo carries the first stamp: the newer decision stays.
    expect(await undoDecision(testDb, first, new Date())).toBe(false);
    expect(await read(id)).toMatchObject({ status: "approved", ownerNote: "otra vez" });

    // Same date, other decision: not the decision this undo made.
    expect(
      await undoDecision(
        testDb,
        { ...first, decision: "rejected", decidedAt: later.toISOString() },
        new Date(),
      ),
    ).toBe(false);

    await testDb
      .update(agentProposals)
      .set({ deletedAt: new Date() })
      .where(eq(agentProposals.id, id));
    expect(
      await undoDecision(
        testDb,
        { id, decision: "approved", decidedAt: later.toISOString() },
        new Date(),
      ),
    ).toBe(false);
  });

  test("expires 24 h after the decision (positive control: just before)", async () => {
    const day = 24 * 60 * 60 * 1000;
    const id = await insertProposal();
    const stamp = (await decideProposal(testDb, { id, decision: "approved", note: null }, NOW))!;
    expect(await undoDecision(testDb, stamp, new Date(NOW.getTime() + day))).toBe(false);
    expect((await read(id)).status).toBe("approved");
    expect(await undoDecision(testDb, stamp, new Date(NOW.getTime() + day - 1000))).toBe(true);
    expect((await read(id)).status).toBe("pending");
  });

  test("an undo twice reverts once", async () => {
    const id = await insertProposal();
    const stamp = (await decideProposal(testDb, { id, decision: "rejected", note: null }, NOW))!;
    expect(await undoDecision(testDb, stamp, new Date())).toBe(true);
    expect(await undoDecision(testDb, stamp, new Date())).toBe(false);
  });
});

describe("readAgentsPage", () => {
  test("strip for every agent (idle when silent), pending oldest first, history without deleted", async () => {
    await testDb.insert(agentStatus).values([
      {
        agent: "lab",
        agentClientId: CLIENT,
        state: "working",
        activity: "Revisa",
        lastSeenAt: new Date(NOW.getTime() - 60_000),
      },
      {
        agent: "music",
        agentClientId: CLIENT,
        state: "waiting",
        activity: "Viejo",
        lastSeenAt: new Date(NOW.getTime() - 31 * 60_000),
      },
    ]);
    const older = await insertProposal({
      title: "Vieja",
      createdAt: new Date("2026-12-20T10:00:00Z"),
    });
    const newer = await insertProposal({
      title: "Nueva",
      createdAt: new Date("2026-12-21T10:00:00Z"),
    });
    const decided = await insertProposal({ title: "Hecha" });
    await decideProposal(testDb, { id: decided, decision: "approved", note: null }, NOW);
    await insertProposal({ title: "Retirada", status: "withdrawn" });
    await insertProposal({ title: "Borrada", status: "withdrawn", deletedAt: new Date() });

    const page = await readAgentsPage(testDb, NOW);

    expect(page.agents).toEqual([
      { agent: "lab", state: "working", activity: "Revisa", lastSeenAt: expect.any(String) },
      { agent: "music", state: "idle", activity: null, lastSeenAt: expect.any(String) },
      { agent: "alimentacion", state: "idle", activity: null, lastSeenAt: null },
    ]);
    expect(page.pending.map((proposal) => proposal.id)).toEqual([older, newer]);
    expect(page.history.map((proposal) => proposal.title).sort()).toEqual(["Hecha", "Retirada"]);
  });
});
