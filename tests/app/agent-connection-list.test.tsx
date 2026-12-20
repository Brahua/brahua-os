import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { AgentConnectionList } from "@/app/(app)/settings/agents/_components/agent-connection-list";
import { revokeAgentAction } from "@/modules/agents/actions";
import { AGENTS_SETTINGS_COPY, CONSENT_COPY } from "@/modules/agents/agents-copy";

vi.mock("@/modules/agents/actions", () => ({ revokeAgentAction: vi.fn() }));
const revoke = vi.mocked(revokeAgentAction);

const LAB = { clientId: "https://a.example/lab.json", name: "Lab", connectedOn: "3 dic 2026" };
const NAMELESS = { clientId: "https://a.example/x.json", name: null, connectedOn: null };

beforeEach(() => {
  revoke.mockReset();
});

describe("AgentConnectionList", () => {
  test("with no agents, says so", () => {
    render(<AgentConnectionList connections={[]} />);
    expect(screen.getByText(AGENTS_SETTINGS_COPY.empty)).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  test("names each agent, or calls it unknown, on its revoke key", () => {
    render(<AgentConnectionList connections={[LAB, NAMELESS]} />);
    expect(screen.getByText(AGENTS_SETTINGS_COPY.connectedOn("3 dic 2026"))).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: `${AGENTS_SETTINGS_COPY.revoke}: Lab` }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", {
        name: `${AGENTS_SETTINGS_COPY.revoke}: ${CONSENT_COPY.unknownAgent}`,
      }),
    ).toBeInTheDocument();
  });

  test("revoking the last agent announces it and focuses the message once the row goes", async () => {
    revoke.mockResolvedValue({ ok: true, data: null });
    const user = userEvent.setup();
    const { rerender } = render(<AgentConnectionList connections={[LAB]} />);

    await user.click(screen.getByRole("button", { name: /Revocar acceso: Lab/ }));

    expect(revoke).toHaveBeenCalledWith({ clientId: LAB.clientId });
    const status = screen.getByRole("status");
    await waitFor(() => expect(status).toHaveTextContent(AGENTS_SETTINGS_COPY.revoked("Lab")));
    // The server's list drops the row (revalidatePath).
    rerender(<AgentConnectionList connections={[]} />);
    await waitFor(() => expect(status).toHaveFocus());
  });

  test("revoking one of several hands focus to the next agent's key", async () => {
    revoke.mockResolvedValue({ ok: true, data: null });
    const user = userEvent.setup();
    const { rerender } = render(<AgentConnectionList connections={[LAB, NAMELESS]} />);

    await user.click(screen.getByRole("button", { name: /Revocar acceso: Lab/ }));
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent(AGENTS_SETTINGS_COPY.revoked("Lab")),
    );
    rerender(<AgentConnectionList connections={[NAMELESS]} />);

    await waitFor(() =>
      expect(screen.getByRole("button", { name: /Revocar acceso: Un agente/ })).toHaveFocus(),
    );
  });

  async function expectFailureAnnounced() {
    const user = userEvent.setup();
    render(<AgentConnectionList connections={[LAB]} />);
    const key = screen.getByRole("button", { name: /Revocar acceso: Lab/ });

    await user.click(key);

    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent(AGENTS_SETTINGS_COPY.revokeFailed),
    );
    expect(key).toHaveAttribute("aria-disabled", "false");
  }

  test("when the action answers not ok, says it failed and the key stays usable", async () => {
    revoke.mockResolvedValue({ ok: false, error: "x" });
    await expectFailureAnnounced();
  });

  test("when the action throws (network), says it failed and the key stays usable", async () => {
    revoke.mockImplementation(async () => {
      throw new TypeError("Failed to fetch");
    });
    render(<AgentConnectionList connections={[LAB]} />);
    const key = screen.getByRole("button", { name: /Revocar acceso: Lab/ });

    await userEvent.setup().click(key);

    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent(AGENTS_SETTINGS_COPY.revokeFailed),
    );
    expect(key).toHaveAttribute("aria-disabled", "false");
  });

  test("while revoking, the key stays focused and a second press does nothing", async () => {
    let finish: (value: { ok: true; data: null }) => void = () => {};
    revoke.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const user = userEvent.setup();
    render(<AgentConnectionList connections={[LAB]} />);
    const key = screen.getByRole("button", { name: /Revocar acceso: Lab/ });

    await user.click(key);
    await user.click(key);

    expect(key).toHaveAttribute("aria-disabled", "true");
    expect(key).toHaveFocus();
    expect(revoke).toHaveBeenCalledTimes(1);
    finish({ ok: true, data: null });
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("revocado"));
  });
});
