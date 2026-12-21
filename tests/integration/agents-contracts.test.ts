// SPEC-agents A5: the contract the /agents page, Hoy and the reminders share.
import { describe, expect, test, vi } from "vitest";
import { countPendingProposals } from "@/modules/agents/contracts";
import { agentProposals } from "@/modules/agents/db/schema";
import { testDb } from "./test-db";

vi.mock("server-only", () => ({}));

const proposal = (overrides: Partial<typeof agentProposals.$inferInsert> = {}) => ({
  agentClientId: "https://agents.example/lab/client.json",
  agent: "lab" as const,
  title: "Pausar pet-care",
  body: "contexto",
  recommendation: "hacerlo",
  ...overrides,
});

describe("countPendingProposals", () => {
  test("is 0 with no proposals", async () => {
    expect(await countPendingProposals(testDb)).toBe(0);
  });

  test("counts only pending proposals that are not deleted", async () => {
    await testDb
      .insert(agentProposals)
      .values([
        proposal({ title: "Pendiente 1" }),
        proposal({ title: "Pendiente 2", agent: "music" }),
        proposal({ title: "Aprobada", status: "approved", decidedAt: new Date() }),
        proposal({ title: "Rechazada", status: "rejected", decidedAt: new Date() }),
        proposal({ title: "Retirada", status: "withdrawn" }),
        proposal({ title: "Borrada", deletedAt: new Date() }),
      ]);
    expect(await countPendingProposals(testDb)).toBe(2);
  });
});
