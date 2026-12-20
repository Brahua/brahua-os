import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";
import ConsentPage from "@/app/(auth)/consent/page";
import { readConsentRequest } from "@/lib/agents-consent";
import { getOwnerSession } from "@/lib/auth";
import { CONSENT_COPY } from "@/modules/agents/agents-copy";

const redirect = vi.hoisted(() =>
  vi.fn((url: string) => {
    throw new Error(`REDIRECT ${url}`);
  }),
);
vi.mock("next/navigation", () => ({ redirect }));
vi.mock("@/lib/auth", () => ({ getOwnerSession: vi.fn() }));
vi.mock("@/lib/agents-consent", () => ({ readConsentRequest: vi.fn() }));
vi.mock("@/app/(auth)/consent/consent-form", () => ({ ConsentForm: () => <p>form</p> }));

const page = async (params: Record<string, string | string[]>) =>
  render(await ConsentPage({ searchParams: Promise.resolve(params) }));

beforeEach(() => {
  redirect.mockClear();
  vi.mocked(getOwnerSession).mockResolvedValue({ user: { id: "owner" } } as never);
});

describe("/consent", () => {
  test("without a session, goes back to /login keeping the agent's signed request", async () => {
    vi.mocked(getOwnerSession).mockResolvedValue(null);
    await expect(
      page({ client_id: "https://a.example/c.json", ba_param: ["a", "b"], sig: "s" }),
    ).rejects.toThrow(
      "REDIRECT /login?client_id=https%3A%2F%2Fa.example%2Fc.json&ba_param=a&ba_param=b&sig=s",
    );
    expect(readConsentRequest).not.toHaveBeenCalled();
  });

  test("a link that does not verify shows only the invalid message", async () => {
    vi.mocked(readConsentRequest).mockResolvedValue(null);
    await page({ client_id: "x" });
    expect(screen.getByText(CONSENT_COPY.invalid)).toBeInTheDocument();
    expect(screen.queryByText("form")).not.toBeInTheDocument();
  });

  test("names the agent, lists what it asks for in Spanish and shows its client_id", async () => {
    vi.mocked(readConsentRequest).mockResolvedValue({
      clientId: "https://a.example/lab.json",
      clientName: "Lab",
      scopes: ["openid", "brahua:read"],
    });
    await page({});
    expect(screen.getByText(CONSENT_COPY.intro("Lab"))).toBeInTheDocument();
    expect(screen.getByRole("listitem")).toHaveTextContent(/finanzas no/);
    expect(screen.getByText("https://a.example/lab.json")).toBeInTheDocument();
    expect(screen.getByText("form")).toBeInTheDocument();
  });

  test("an agent without a name is called unknown, never left blank", async () => {
    vi.mocked(readConsentRequest).mockResolvedValue({
      clientId: "https://a.example/x.json",
      clientName: null,
      scopes: [],
    });
    await page({});
    expect(screen.getByText(CONSENT_COPY.intro(CONSENT_COPY.unknownAgent))).toBeInTheDocument();
  });
});
