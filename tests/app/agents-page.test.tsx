// SPEC-agents A5: /agents. The page reads for the owner only; the screen shows the strip, the inbox
// and the history, opens a proposal in a sheet (links show their address), decides with a note and
// offers the exact «Deshacer». Actions are mocked (tests/modules/agents-decide-action.test.ts).
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, test, vi } from "vitest";
import AgentsPage from "@/app/(app)/agents/page";
import { requireOwner } from "@/lib/auth";
import { PROPOSAL_NOTE_MAX_LENGTH } from "@/modules/agents/agents-constants";
import { AGENTS_PAGE_COPY as COPY } from "@/modules/agents/agents-copy";
import { AgentsScreen, type AgentsScreenProps } from "@/modules/agents/components/agents-screen";
import { readAgentsPage, type InboxProposal } from "@/modules/agents/decisions";
import { decideProposalAction, undoProposalDecisionAction } from "@/modules/agents/inbox-actions";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
}));
vi.mock("@/lib/auth", () => ({ requireOwner: vi.fn() }));
vi.mock("@/lib/db", () => ({ getDb: () => ({ fake: "db" }) }));
vi.mock("@/modules/agents/decisions", () => ({ readAgentsPage: vi.fn() }));
vi.mock("@/modules/agents/inbox-actions", () => ({
  decideProposalAction: vi.fn(),
  undoProposalDecisionAction: vi.fn(),
}));
const decide = vi.mocked(decideProposalAction);
const undo = vi.mocked(undoProposalDecisionAction);

const proposal = (overrides: Partial<InboxProposal> = {}): InboxProposal => ({
  id: "0b7f3c1e-2a4d-4c5e-9f60-718293a4b5c6",
  agent: "lab",
  title: "Pausar pet-care hasta enero",
  body: "Mira [el tablero](https://linear.example/board).",
  options: ["Pausar", "Seguir"],
  recommendation: "Pausar",
  ifNotDone: "Se acumula trabajo",
  status: "pending",
  ownerNote: null,
  createdAt: "2026-12-21T15:00:00.000Z",
  decidedAt: null,
  ...overrides,
});

const SECOND = proposal({
  id: "1c8f3c1e-2a4d-4c5e-9f60-718293a4b5c7",
  title: "Cambiar plan",
  agent: "music",
});

const PROPS: AgentsScreenProps = {
  agents: [
    {
      agent: "lab",
      state: "working",
      activity: "Revisa Linear",
      lastSeenAt: "2026-12-21T15:00:00Z",
    },
    { agent: "music", state: "waiting", activity: null, lastSeenAt: "2026-12-21T15:00:00Z" },
    { agent: "alimentacion", state: "idle", activity: null, lastSeenAt: null },
  ],
  pending: [proposal(), SECOND],
  history: [
    proposal({
      id: "2d9f3c1e-2a4d-4c5e-9f60-718293a4b5c8",
      title: "Vieja",
      status: "rejected",
      ownerNote: "No ahora",
      decidedAt: "2026-12-20T15:00:00.000Z",
    }),
  ],
};

const STAMP = {
  id: proposal().id,
  decision: "approved" as const,
  decidedAt: "2026-12-21T16:00:00.000Z",
};

beforeEach(() => {
  decide.mockReset();
  undo.mockReset();
});

describe("AgentsPage", () => {
  test("checks the owner before reading", async () => {
    vi.mocked(readAgentsPage).mockResolvedValue({ agents: [], pending: [], history: [] });
    render(await AgentsPage());
    expect(requireOwner).toHaveBeenCalled();
    expect(screen.getByRole("heading", { level: 1, name: COPY.title })).toBeInTheDocument();
    expect(screen.getByText(COPY.inboxEmpty)).toBeInTheDocument();
    expect(screen.getByText(COPY.historyEmpty)).toBeInTheDocument();
  });
});

describe("AgentsScreen", () => {
  test("the strip names every agent with its state in words and its line", () => {
    render(<AgentsScreen {...PROPS} />);
    const strip = screen.getByRole("region", { name: COPY.stripLabel });
    const entries = within(strip).getAllByRole("listitem");
    expect(entries.map((entry) => entry.textContent)).toEqual([
      "LabTrabajandoRevisa Linear",
      `MusicEsperando${COPY.noActivity}`,
      `AlimentaciónLibre${COPY.noActivity}`,
    ]);
    expect(entries[0].querySelector(".bo-led--signal.is-on")).not.toBeNull();
    expect(entries[1].querySelector(".bo-agent-led--waiting.is-on")).not.toBeNull();
    expect(entries[2].querySelector(".bo-agent-led--idle:not(.is-on)")).not.toBeNull();
  });

  test("inbox and history list their proposals with the self-declared signer", () => {
    render(<AgentsScreen {...PROPS} />);
    const inbox = screen.getByRole("list", { name: new RegExp(COPY.inbox) });
    expect(within(inbox).getAllByRole("button")).toHaveLength(2);
    expect(within(inbox).getByText(/Firma: Lab/)).toBeInTheDocument();
    const history = screen.getByRole("list", { name: COPY.history });
    expect(within(history).getByRole("button", { name: /Vieja/ })).toHaveTextContent("Rechazada");
  });

  test("a proposal opens with its whole text, and every link shows its address", async () => {
    const user = userEvent.setup();
    render(<AgentsScreen {...PROPS} />);
    await user.click(screen.getByRole("button", { name: /Pausar pet-care/ }));
    const sheet = await screen.findByRole("dialog", { name: "Pausar pet-care hasta enero" });
    expect(within(sheet).getByText(COPY.selfDeclared)).toBeInTheDocument();
    expect(within(sheet).getByRole("link", { name: /el tablero/ })).toHaveAttribute(
      "href",
      "https://linear.example/board",
    );
    expect(sheet).toHaveTextContent("(https://linear.example/board)");
    expect(
      within(sheet)
        .getAllByRole("listitem")
        .map((item) => item.textContent),
    ).toEqual(["Pausar", "Seguir"]);
    expect(sheet).toHaveTextContent("Se acumula trabajo");
  });

  test("a decided proposal shows its status and note, without decision keys", async () => {
    const user = userEvent.setup();
    render(<AgentsScreen {...PROPS} />);
    await user.click(screen.getByRole("button", { name: /Vieja/ }));
    const sheet = await screen.findByRole("dialog", { name: "Vieja" });
    expect(sheet).toHaveTextContent("No ahora");
    expect(within(sheet).queryByRole("button", { name: COPY.approve })).toBeNull();
  });

  test("approve with a note: the notice offers Deshacer, focus goes to the next proposal, undo is exact", async () => {
    decide.mockResolvedValue({ ok: true, data: STAMP });
    undo.mockResolvedValue({ ok: true, data: null });
    const user = userEvent.setup();
    const { rerender } = render(<AgentsScreen {...PROPS} />);
    await user.click(screen.getByRole("button", { name: /Pausar pet-care/ }));
    const sheet = await screen.findByRole("dialog");
    await user.type(within(sheet).getByRole("textbox", { name: COPY.note }), "Dale");
    await user.click(within(sheet).getByRole("button", { name: COPY.approve }));

    expect(decide).toHaveBeenCalledWith({ id: STAMP.id, decision: "approved", note: "Dale" });
    // The server's page drops it from the inbox (revalidatePath).
    rerender(
      <AgentsScreen
        {...PROPS}
        pending={[SECOND]}
        history={[
          proposal({ status: "approved", ownerNote: "Dale", decidedAt: STAMP.decidedAt }),
          ...PROPS.history,
        ]}
      />,
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(screen.getByRole("button", { name: /Cambiar plan/ })).toHaveFocus());

    await user.click(await screen.findByRole("button", { name: COPY.undo }));
    expect(undo).toHaveBeenCalledWith(STAMP);
  });

  test("a stale undo says the proposal changed meanwhile", async () => {
    decide.mockResolvedValue({ ok: true, data: STAMP });
    undo.mockResolvedValue({ ok: false, error: COPY.changedMeanwhile });
    const user = userEvent.setup();
    render(<AgentsScreen {...PROPS} />);
    await user.click(screen.getByRole("button", { name: /Pausar pet-care/ }));
    await user.click(
      within(await screen.findByRole("dialog")).getByRole("button", { name: COPY.approve }),
    );
    await user.click(await screen.findByRole("button", { name: COPY.undo }));
    expect(await screen.findByText(COPY.changedMeanwhile)).toBeInTheDocument();
  });

  test("a proposal no longer pending: the error shows and the sheet stays", async () => {
    decide.mockResolvedValue({ ok: false, error: COPY.notPending });
    const user = userEvent.setup();
    render(<AgentsScreen {...PROPS} />);
    await user.click(screen.getByRole("button", { name: /Pausar pet-care/ }));
    const sheet = await screen.findByRole("dialog");
    await user.click(within(sheet).getByRole("button", { name: COPY.reject }));
    expect(await screen.findByText(COPY.notPending)).toBeInTheDocument();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  test("a note over the limit blocks both keys (aria-disabled, focusable) and sends nothing", async () => {
    const user = userEvent.setup();
    render(<AgentsScreen {...PROPS} />);
    await user.click(screen.getByRole("button", { name: /Pausar pet-care/ }));
    const sheet = await screen.findByRole("dialog");
    const field = within(sheet).getByRole("textbox", { name: COPY.note });
    await user.click(field);
    await user.paste("x".repeat(PROPOSAL_NOTE_MAX_LENGTH + 1));
    const approve = within(sheet).getByRole("button", { name: COPY.approve });
    expect(approve).toHaveAttribute("aria-disabled", "true");
    expect(approve).not.toBeDisabled();
    await user.click(approve);
    expect(decide).not.toHaveBeenCalled();
    expect(sheet).toHaveTextContent(COPY.noteTooLong(PROPOSAL_NOTE_MAX_LENGTH));
  });
});
