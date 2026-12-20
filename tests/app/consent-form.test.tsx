import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { ConsentForm } from "@/app/(auth)/consent/consent-form";
import { authClient } from "@/lib/auth-client";
import { CONSENT_COPY } from "@/modules/agents/agents-copy";

vi.mock("@/lib/auth-client", () => ({ authClient: { $fetch: vi.fn() } }));
const $fetch = vi.mocked(authClient.$fetch);
const assign = vi.fn();

beforeEach(() => {
  $fetch.mockReset();
  assign.mockReset();
  vi.stubGlobal("location", { ...window.location, assign });
});
afterEach(() => vi.unstubAllGlobals());

describe("ConsentForm", () => {
  test("Permitir accepts and goes back to the agent with the code", async () => {
    $fetch.mockResolvedValue({
      data: { url: "http://localhost:33418/callback?code=c" },
      error: null,
    } as never);
    const user = userEvent.setup();
    render(<ConsentForm />);

    await user.click(screen.getByRole("button", { name: CONSENT_COPY.allow }));

    expect($fetch).toHaveBeenCalledWith(
      "/oauth2/consent",
      expect.objectContaining({ method: "POST", body: { accept: true } }),
    );
    await waitFor(() =>
      expect(assign).toHaveBeenCalledWith("http://localhost:33418/callback?code=c"),
    );
  });

  test("Cancelar denies and still returns to the agent (access_denied)", async () => {
    $fetch.mockResolvedValue({
      data: { redirect: true, url: "http://localhost:1/cb?error=access_denied" },
      error: null,
    } as never);
    const user = userEvent.setup();
    render(<ConsentForm />);

    await user.click(screen.getByRole("button", { name: CONSENT_COPY.cancel }));

    expect($fetch).toHaveBeenCalledWith(
      "/oauth2/consent",
      expect.objectContaining({ body: { accept: false } }),
    );
    await waitFor(() =>
      expect(assign).toHaveBeenCalledWith("http://localhost:1/cb?error=access_denied"),
    );
  });

  test("a failure is announced, keys stay focusable and can be pressed again", async () => {
    $fetch.mockResolvedValueOnce({ data: null, error: { status: 400 } } as never);
    const user = userEvent.setup();
    render(<ConsentForm />);
    const allow = screen.getByRole("button", { name: CONSENT_COPY.allow });

    await user.click(allow);

    expect(await screen.findByRole("alert")).toHaveTextContent(CONSENT_COPY.failed);
    expect(allow).toHaveAttribute("aria-disabled", "false");
    expect(allow).toHaveAccessibleDescription(CONSENT_COPY.failed);
    expect(assign).not.toHaveBeenCalled();
  });

  test("never follows a URL that is not http(s)", async () => {
    $fetch.mockResolvedValue({ data: { url: "javascript:alert(1)" }, error: null } as never);
    const user = userEvent.setup();
    render(<ConsentForm />);

    await user.click(screen.getByRole("button", { name: CONSENT_COPY.allow }));

    expect(await screen.findByRole("alert")).toHaveTextContent(CONSENT_COPY.failed);
    expect(assign).not.toHaveBeenCalled();
  });
});
