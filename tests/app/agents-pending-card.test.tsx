// A5 (part B) of `agents`: the card on Hoy, «N propuestas esperando», and its composition root
// (src/lib/agent-extensions.tsx), which renders it only when something waits. The count itself is
// tested against Postgres in tests/integration/agents-contracts.test.ts.
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { getPendingProposalsSlot } from "@/lib/agent-extensions";
import { PendingProposalsCard } from "@/modules/agents/components/pending-proposals-card";
import { countPendingProposals } from "@/modules/agents/contracts";

vi.mock("@/lib/db", () => ({ getDb: () => ({}) }));
vi.mock("@/modules/agents/contracts", async () => ({
  AGENTS_PATH: "/agents",
  countPendingProposals: vi.fn(),
  PendingProposalsCard: (
    await vi.importActual<typeof import("@/modules/agents/components/pending-proposals-card")>(
      "@/modules/agents/components/pending-proposals-card",
    )
  ).PendingProposalsCard,
}));

describe("PendingProposalsCard", () => {
  test("plural: a region with its heading and a link to /agents that carries the count", () => {
    render(<PendingProposalsCard count={3} />);
    expect(screen.getByRole("region", { name: "3 propuestas esperando" })).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { level: 2, name: "3 propuestas esperando" }),
    ).toBeInTheDocument();
    const link = screen.getByRole("link", { name: "Ver las 3 propuestas" });
    expect(link).toHaveAttribute("href", "/agents");
  });

  test("singular", () => {
    render(<PendingProposalsCard count={1} />);
    expect(screen.getByRole("heading", { name: "1 propuesta esperando" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Ver la propuesta" })).toHaveAttribute(
      "href",
      "/agents",
    );
  });
});

describe("getPendingProposalsSlot", () => {
  beforeEach(() => vi.mocked(countPendingProposals).mockReset());

  test("nothing when no proposal waits", async () => {
    vi.mocked(countPendingProposals).mockResolvedValue(0);
    expect(await getPendingProposalsSlot()).toBeNull();
  });

  test("the card with the count when some wait", async () => {
    vi.mocked(countPendingProposals).mockResolvedValue(2);
    render(<>{await getPendingProposalsSlot()}</>);
    expect(screen.getByRole("link", { name: "Ver las 2 propuestas" })).toBeInTheDocument();
  });
});
