// @vitest-environment node
import { describe, expect, test, vi } from "vitest";
import { effectiveState } from "@/modules/agents/agent-status";

vi.mock("server-only", () => ({}));

describe("effectiveState (SPEC-agents: idle after 30 min without news, computed on read)", () => {
  const seen = new Date("2026-12-16T15:00:00Z");
  const after = (ms: number) => new Date(seen.getTime() + ms);

  test("keeps the reported state for 30 minutes, then reads idle", () => {
    expect(effectiveState("working", seen, after(29 * 60_000 + 59_999))).toBe("working");
    expect(effectiveState("waiting", seen, after(29 * 60_000))).toBe("waiting");
    expect(effectiveState("working", seen, after(30 * 60_000))).toBe("idle");
    expect(effectiveState("idle", seen, after(0))).toBe("idle");
  });
});
