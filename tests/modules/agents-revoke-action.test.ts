// Ajustes → Agentes (SPEC-agents, A2): the revoke Server Action validates the client id and
// revokes only for the signed-in owner. ownerAction is reduced to its Zod parse plus a fake
// session (its owner check has its own tests).
import { revalidatePath } from "next/cache";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { revokeAgentAction } from "@/modules/agents/actions";
import { revokeAgentAccess } from "@/modules/agents/agent-access";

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
vi.mock("@/modules/agents/agent-access", () => ({ revokeAgentAccess: vi.fn() }));

beforeEach(() => {
  vi.mocked(revokeAgentAccess).mockReset();
  vi.mocked(revalidatePath).mockReset();
});

describe("revokeAgentAction", () => {
  test("revokes that agent for the owner and refreshes Ajustes → Agentes", async () => {
    const clientId = "https://agents.example/lab/client.json";

    expect(await revokeAgentAction({ clientId })).toEqual({ ok: true, data: null });

    expect(revokeAgentAccess).toHaveBeenCalledWith(DB, "owner-1", clientId);
    expect(revalidatePath).toHaveBeenCalledWith("/settings/agents");
  });

  test.each([
    ["empty", { clientId: "" }],
    ["too long", { clientId: `https://a.example/${"x".repeat(2048)}` }],
    ["a newline", { clientId: "https://a.example/\nx" }],
    ["not a string", { clientId: 42 }],
    ["missing", {}],
  ])("refuses a client id that is %s without touching anything", async (_case, input) => {
    expect((await revokeAgentAction(input)).ok).toBe(false);
    expect(revokeAgentAccess).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});
