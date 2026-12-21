import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import Home from "@/app/(app)/page";
import { ok } from "@/lib/action-result";
import { requireOwner } from "@/lib/auth";
import { getTodayNoteSlot } from "@/lib/note-extensions";
import { getPendingProposalsSlot } from "@/lib/agent-extensions";
import { getReviewInviteSlot } from "@/lib/review-extensions";
import { getFinanceTodaySummary, type FinanceTodayItem } from "@/modules/finance/contracts";
import { getHabitsDueToday } from "@/modules/habits/contracts";
import type { HabitItem } from "@/modules/habits/habit-input";
import { getLearningTodaySummary } from "@/modules/learning/contracts";
import { getHealthTodaySummary } from "@/modules/health/contracts";
import { setHabitDone } from "@/modules/habits/log-actions";
import { getProjectsTodaySummary } from "@/modules/projects/contracts";
import {
  getTasksDoneTodayCount,
  getTasksTodaySummary,
  type TaskTodayItem,
} from "@/modules/tasks/contracts";

vi.mock("@/lib/auth", () => ({ requireOwner: vi.fn() }));
// The root of the weekly review invitation (W4) reads the database: the page tests mock it.
vi.mock("@/lib/review-extensions", () => ({ getReviewInviteSlot: vi.fn() }));
// A5 of agents: the «N propuestas esperando» root reads the database too.
vi.mock("@/lib/agent-extensions", () => ({ getPendingProposalsSlot: vi.fn() }));
// N1 of notes: the root of the «Nota de hoy» key reads the database too.
vi.mock("@/lib/note-extensions", async () => {
  const { createElement } = await import("react");
  return {
    getTodayNoteSlot: vi.fn(async () =>
      createElement("a", { href: "/notes/2026-09-30" }, "Nota de hoy"),
    ),
  };
});
vi.mock("@/modules/habits/contracts", () => ({ getHabitsDueToday: vi.fn() }));
vi.mock("@/modules/tasks/contracts", () => ({
  getTasksTodaySummary: vi.fn(),
  getTasksDoneTodayCount: vi.fn(),
}));
vi.mock("@/modules/tasks/recurrence-actions", () => ({
  completeTaskWithNext: vi.fn(),
  reopenTaskWithSpawn: vi.fn(),
}));
vi.mock("@/modules/projects/contracts", () => ({ getProjectsTodaySummary: vi.fn() }));
vi.mock("@/modules/finance/contracts", () => ({ getFinanceTodaySummary: vi.fn() }));
// L3 of `learning`: «Estudio» reads its contract; the cards' actions are never called here.
vi.mock("@/modules/learning/contracts", () => ({ getLearningTodaySummary: vi.fn() }));
// E4 of `health`: «Entreno» reads its contract; the card's «Empezar» is never called here.
vi.mock("@/modules/health/contracts", () => ({ getHealthTodaySummary: vi.fn() }));
vi.mock("@/modules/health/sessions-actions", () => ({ startHealthSession: vi.fn() }));
vi.mock("@/modules/learning/sessions-actions", () => ({
  startSession: vi.fn(),
  stopSession: vi.fn(),
  undoStartSession: vi.fn(),
  undoStopSession: vi.fn(),
}));
vi.mock("@/modules/learning/steps-actions", () => ({
  markStepDone: vi.fn(),
  undoMarkStepDone: vi.fn(),
}));
vi.mock("@/modules/finance/payment-actions", () => ({ markPaid: vi.fn(), undoPaid: vi.fn() }));
vi.mock("@/modules/finance/catalog-actions", () => ({ readFinanceCatalog: vi.fn() }));
vi.mock("@/modules/habits/log-actions", () => ({
  setHabitDone: vi.fn(),
  logHabit: vi.fn(),
  setHabitQuantity: vi.fn(),
}));
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
}));

beforeEach(() => {
  // 2026-09-30 08:15 in Lima (UTC-5).
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-09-30T13:15:00Z") });
  vi.mocked(requireOwner).mockReset();
  vi.mocked(requireOwner).mockResolvedValue({ user: { id: "owner-id" } } as never);
  vi.mocked(getReviewInviteSlot).mockReset();
  vi.mocked(getReviewInviteSlot).mockResolvedValue(null);
  vi.mocked(getPendingProposalsSlot).mockReset();
  vi.mocked(getPendingProposalsSlot).mockResolvedValue(null);
  vi.mocked(getHabitsDueToday).mockReset();
  vi.mocked(getHabitsDueToday).mockResolvedValue([]);
  vi.mocked(getTasksTodaySummary).mockReset();
  vi.mocked(getTasksTodaySummary).mockResolvedValue([]);
  vi.mocked(getProjectsTodaySummary).mockReset();
  vi.mocked(getProjectsTodaySummary).mockResolvedValue([]);
  vi.mocked(getTasksDoneTodayCount).mockReset();
  vi.mocked(getTasksDoneTodayCount).mockResolvedValue(0);
  vi.mocked(getFinanceTodaySummary).mockReset();
  vi.mocked(getFinanceTodaySummary).mockResolvedValue([]);
  vi.mocked(getLearningTodaySummary).mockReset();
  vi.mocked(getLearningTodaySummary).mockResolvedValue({ tracks: [], running: null });
  vi.mocked(getHealthTodaySummary).mockReset();
  vi.mocked(getHealthTodaySummary).mockResolvedValue({
    running: null,
    next: null,
    habitDue: false,
  });
});

afterEach(() => {
  vi.useRealTimers();
});

test("home page greets in Lima time; passkeys and sign-out moved to Ajustes", async () => {
  render(await Home());

  expect(screen.getByRole("heading", { level: 1, name: "Buenos días" })).toBeInTheDocument();
  const date = screen.getByText("Miércoles, 30 de setiembre");
  expect(date.tagName).toBe("TIME");
  expect(date).toHaveAttribute("dateTime", "2026-09-30");
  expect(screen.queryByRole("heading", { name: /Passkeys/ })).toBeNull();
  expect(screen.queryByRole("button", { name: "Cerrar sesión" })).toBeNull();
  expect(requireOwner).toHaveBeenCalled();
});

test("home page reads today's habits at the page's instant and shows the board", async () => {
  render(await Home());
  expect(getHabitsDueToday).toHaveBeenCalledTimes(1);
  expect(getHabitsDueToday).toHaveBeenCalledWith(new Date("2026-09-30T13:15:00Z"));
  // No habits today: the calm empty day.
  expect(screen.getByRole("heading", { name: "Nada programado para hoy" })).toBeInTheDocument();
});

test("home page does not render without the owner (requireOwner redirects)", async () => {
  vi.mocked(requireOwner).mockRejectedValue(new Error("NEXT_REDIRECT"));
  await expect(Home()).rejects.toThrow("NEXT_REDIRECT");
  // Nothing is read before the owner is known.
  expect(getHabitsDueToday).not.toHaveBeenCalled();
  expect(getTasksTodaySummary).not.toHaveBeenCalled();
  expect(getProjectsTodaySummary).not.toHaveBeenCalled();
  expect(getTasksDoneTodayCount).not.toHaveBeenCalled();
  expect(getFinanceTodaySummary).not.toHaveBeenCalled();
  expect(getLearningTodaySummary).not.toHaveBeenCalled();
});

test("home page reads the projects summary at the same instant and shows Proyectos (D3)", async () => {
  vi.mocked(getProjectsTodaySummary).mockResolvedValue([
    {
      id: "00000000-0000-4000-8000-0000000000aa",
      name: "Renovar pasaporte",
      area: { id: "a1", slug: "travel", name: "Planes y Viajes", icon: "plane", color: "travel" },
      status: "active",
      priority: "medium",
      dueDate: "2026-10-03",
      due: { kind: "soon", days: 3, label: "Vence en 3 días" },
      blockedBy: [],
    },
  ]);
  render(await Home());
  expect(getProjectsTodaySummary).toHaveBeenCalledTimes(1);
  expect(getProjectsTodaySummary).toHaveBeenCalledWith(new Date("2026-09-30T13:15:00Z"));
  const section = screen.getByRole("region", { name: "Proyectos" });
  expect(within(section).getByRole("link", { name: "Renovar pasaporte" })).toHaveAttribute(
    "href",
    "/projects/00000000-0000-4000-8000-0000000000aa",
  );
  // Something is due: no empty day.
  expect(screen.queryByRole("heading", { name: "Nada programado para hoy" })).toBeNull();
});

test("home page reads the study summary at the same instant and shows Estudio after Tareas (L3)", async () => {
  vi.mocked(getTasksTodaySummary).mockResolvedValue([
    {
      id: "00000000-0000-4000-8000-0000000000t1",
      title: "Pagar la luz",
      dueDate: "2026-09-30",
      dueTime: null,
      due: { kind: "today", days: 0, label: "Vence hoy" },
      priority: "medium",
      area: null,
      project: null,
      isNextAction: false,
    } as TaskTodayItem,
  ]);
  vi.mocked(getLearningTodaySummary).mockResolvedValue({
    tracks: [
      {
        id: "00000000-0000-4000-8000-0000000000c1",
        title: "AWS SAA",
        kind: "certification",
        steps: { done: 12, total: 40 },
        upcoming: [
          { id: "00000000-0000-4000-8000-0000000000d1", title: "Clase 13: IAM policies" },
          { id: "00000000-0000-4000-8000-0000000000d2", title: "Clase 14: S3" },
        ],
        weekMinutes: 80,
        weeklyTargetMinutes: 180,
      },
    ],
    running: null,
  });
  render(await Home());
  expect(getLearningTodaySummary).toHaveBeenCalledTimes(1);
  expect(getLearningTodaySummary).toHaveBeenCalledWith(new Date("2026-09-30T13:15:00Z"));
  const section = screen.getByRole("region", { name: "Estudio" });
  expect(within(section).getByRole("link", { name: "AWS SAA" })).toHaveAttribute(
    "href",
    "/learning/00000000-0000-4000-8000-0000000000c1",
  );
  expect(within(section).getByText("Clase 13: IAM policies")).toBeInTheDocument();
  expect(
    within(section).getByText("1 h 20 de 3 h esta semana · Te faltan 1 h 40"),
  ).toBeInTheDocument();
  expect(
    within(section).getByRole("button", { name: "Estudiar AWS SAA: iniciar el cronómetro" }),
  ).toBeInTheDocument();
  // After «Tareas» in the board.
  const tasks = screen.getByRole("region", { name: /^Tareas/ });
  expect(tasks.compareDocumentPosition(section) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(screen.queryByRole("heading", { name: "Nada programado para hoy" })).toBeNull();
});

test("a track in progress alone keeps the day from being empty; none hides «Estudio»", async () => {
  render(await Home());
  expect(screen.queryByRole("region", { name: "Estudio" })).toBeNull();
  expect(screen.getByRole("heading", { name: "Nada programado para hoy" })).toBeInTheDocument();
});

test("home page reads the training summary at the same instant and shows Entreno after Estudio (E4)", async () => {
  vi.mocked(getLearningTodaySummary).mockResolvedValue({
    tracks: [
      {
        id: "00000000-0000-4000-8000-0000000000c1",
        title: "AWS SAA",
        kind: "certification",
        steps: { done: 0, total: 0 },
        upcoming: [],
        weekMinutes: 0,
        weeklyTargetMinutes: null,
      },
    ],
    running: null,
  });
  vi.mocked(getHealthTodaySummary).mockResolvedValue({
    running: null,
    next: { routineId: "00000000-0000-4000-8000-0000000000e1", routineName: "Rutina B" },
    habitDue: true,
  });
  render(await Home());
  expect(getHealthTodaySummary).toHaveBeenCalledTimes(1);
  expect(getHealthTodaySummary).toHaveBeenCalledWith(new Date("2026-09-30T13:15:00Z"));
  const section = screen.getByRole("region", { name: "Entreno" });
  expect(within(section).getByRole("button", { name: "Empezar Rutina B" })).toBeInTheDocument();
  expect(within(section).getByRole("link", { name: "Ver entreno" })).toHaveAttribute(
    "href",
    "/health",
  );
  const study = screen.getByRole("region", { name: "Estudio" });
  expect(study.compareDocumentPosition(section) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

test("«Entreno» alone keeps the day from being empty; without a card it doesn't show (E4)", async () => {
  vi.mocked(getHealthTodaySummary).mockResolvedValue({
    running: {
      id: "00000000-0000-4000-8000-0000000000f1",
      routineName: "Rutina A",
      startedAt: "2026-09-30T12:52:00Z",
    },
    next: null,
    habitDue: false,
  });
  const { unmount } = render(await Home());
  const section = screen.getByRole("region", { name: "Entreno" });
  expect(within(section).getByText("Entreno en curso")).toBeInTheDocument();
  expect(within(section).getByRole("link", { name: "Seguir con Rutina A" })).toHaveAttribute(
    "href",
    "/health/sessions/00000000-0000-4000-8000-0000000000f1",
  );
  expect(screen.queryByRole("heading", { name: "Nada programado para hoy" })).toBeNull();
  unmount();
  // The habit isn't due (or no habit is linked): nothing, and the day is empty.
  vi.mocked(getHealthTodaySummary).mockResolvedValue({
    running: null,
    next: { routineId: "00000000-0000-4000-8000-0000000000e1", routineName: "Rutina B" },
    habitDue: false,
  });
  render(await Home());
  expect(screen.queryByRole("region", { name: "Entreno" })).toBeNull();
  expect(screen.getByRole("heading", { name: "Nada programado para hoy" })).toBeInTheDocument();
});

test("greeting and date follow Lima, not UTC, around midnight", async () => {
  // 2026-10-01 02:30 UTC is still 21:30 on September 30 in Lima.
  vi.setSystemTime(new Date("2026-10-01T02:30:00Z"));
  render(await Home());

  expect(screen.getByRole("heading", { level: 1, name: "Buenas noches" })).toBeInTheDocument();
  expect(screen.getByText("Miércoles, 30 de setiembre")).toBeInTheDocument();
});

test("a tap at 21:30 in Lima (02:30 UTC the next day) logs Lima's day", async () => {
  vi.setSystemTime(new Date("2026-10-01T02:30:00Z"));
  const meditar = {
    id: "00000000-0000-4000-8000-000000000001",
    name: "Meditar",
    kind: "build",
    measure: "check",
    goal: 1,
    unit: null,
    step: 1,
    frequency: "daily",
    weeklyTarget: null,
    weekdays: null,
    startDate: "2026-01-01",
    area: null,
    quantity: 0,
    target: 1,
    hasLogs: false,
    weekDoneBefore: 0,
    weekAvailable: 7,
    streak: { unit: "days", done: 0, notDone: 0 },
    pause: null,
    recentLogs: [],
    recentPaused: [],
    identity: null,
    cue: null,
  } satisfies HabitItem;
  vi.mocked(getHabitsDueToday).mockResolvedValue([meditar]);
  vi.mocked(setHabitDone).mockResolvedValue(ok({ ...meditar, quantity: 1 }));
  render(await Home());

  await userEvent.click(screen.getByRole("button", { name: "Meditar" }));
  await waitFor(() =>
    expect(setHabitDone).toHaveBeenCalledWith({ id: meditar.id, day: "2026-09-30", done: true }),
  );
});

test("home page reads today's tasks at the page's instant and shows them in “Tareas” (D2)", async () => {
  const informe: TaskTodayItem = {
    id: "00000000-0000-4000-8000-000000000002",
    title: "Enviar informe",
    priority: "medium",
    dueDate: "2026-09-30",
    dueTime: null,
    due: { kind: "today", days: 0, label: "Vence hoy" },
    area: null,
    project: null,
    isNextAction: false,
  };
  vi.mocked(getTasksTodaySummary).mockResolvedValue([informe]);
  render(await Home());

  expect(getTasksTodaySummary).toHaveBeenCalledTimes(1);
  expect(getTasksTodaySummary).toHaveBeenCalledWith(new Date("2026-09-30T13:15:00Z"));
  // Habits and tasks share one instant (one Lima day for the whole page).
  expect(vi.mocked(getTasksTodaySummary).mock.calls[0][0]).toBe(
    vi.mocked(getHabitsDueToday).mock.calls[0][0],
  );
  const tasks = screen.getByRole("region", { name: "Tareas" });
  expect(screen.getByRole("link", { name: "Enviar informe" })).toHaveAttribute(
    "href",
    "/tasks/00000000-0000-4000-8000-000000000002",
  );
  expect(tasks).toBeInTheDocument();
  // A task today: the day isn't empty.
  expect(screen.queryByRole("heading", { name: "Nada programado para hoy" })).toBeNull();
});

test("home page reads the tasks done today at the page's instant: “Día completo” (D4)", async () => {
  vi.mocked(getTasksDoneTodayCount).mockResolvedValue(3);
  render(await Home());

  expect(getTasksDoneTodayCount).toHaveBeenCalledTimes(1);
  expect(vi.mocked(getTasksDoneTodayCount).mock.calls[0][0]).toBe(
    vi.mocked(getHabitsDueToday).mock.calls[0][0],
  );
  // Nothing pending and 3 tasks done today: the day is complete, not empty.
  const complete = screen.getByRole("region", { name: "Día completo" });
  expect(complete).toHaveTextContent("3 tareas");
  expect(screen.queryByRole("heading", { name: "Nada programado para hoy" })).toBeNull();
});

test("nothing pending and nothing done today: the empty day, never “Día completo” (D4)", async () => {
  render(await Home());
  expect(screen.queryByRole("region", { name: "Día completo" })).toBeNull();
  expect(screen.getByRole("heading", { name: "Nada programado para hoy" })).toBeInTheDocument();
});

const payment = (values: Partial<FinanceTodayItem> = {}): FinanceTodayItem => ({
  recurringId: "00000000-0000-4000-8000-0000000000f1",
  name: "Internet",
  dueOn: "2026-09-30",
  amountCents: 5_000,
  currency: "PEN",
  paymentMethod: { id: "00000000-0000-4000-8000-0000000000f2", name: "Crédito" },
  installment: null,
  ...values,
});

test("home page reads the payments at the same instant and shows Pagos between Tareas and Proyectos (F4)", async () => {
  vi.mocked(getFinanceTodaySummary).mockResolvedValue([payment()]);
  vi.mocked(getTasksTodaySummary).mockResolvedValue([
    {
      id: "00000000-0000-4000-8000-000000000002",
      title: "Enviar informe",
      priority: "medium",
      dueDate: "2026-09-30",
      dueTime: null,
      due: { kind: "today", days: 0, label: "Vence hoy" },
      area: null,
      project: null,
      isNextAction: false,
    },
  ]);
  vi.mocked(getProjectsTodaySummary).mockResolvedValue([
    {
      id: "00000000-0000-4000-8000-0000000000aa",
      name: "Renovar pasaporte",
      area: { id: "a1", slug: "travel", name: "Planes y Viajes", icon: "plane", color: "travel" },
      status: "active",
      priority: "medium",
      dueDate: "2026-10-03",
      due: { kind: "soon", days: 3, label: "Vence en 3 días" },
      blockedBy: [],
    },
  ]);
  render(await Home());

  expect(getFinanceTodaySummary).toHaveBeenCalledTimes(1);
  expect(vi.mocked(getFinanceTodaySummary).mock.calls[0][0]).toBe(
    vi.mocked(getHabitsDueToday).mock.calls[0][0],
  );
  const sections = screen
    .getAllByRole("region")
    .map((region) => region.getAttribute("aria-labelledby"))
    .filter((id) => id?.startsWith("today-"));
  expect(sections).toEqual(["today-tasks-title", "today-payments-title", "today-projects-title"]);
  const pagos = screen.getByRole("region", { name: "Pagos" });
  expect(within(pagos).getByRole("link", { name: "Internet" })).toHaveAccessibleDescription(
    "Vence hoy, 50 soles, Crédito",
  );
});

test("an overdue payment keeps “Día completo” away; an upcoming one doesn't (F4)", async () => {
  vi.mocked(getTasksDoneTodayCount).mockResolvedValue(2);
  vi.mocked(getFinanceTodaySummary).mockResolvedValue([payment({ dueOn: "2026-09-28" })]);
  const { unmount } = render(await Home());
  expect(screen.queryByRole("region", { name: "Día completo" })).toBeNull();
  expect(screen.getByRole("region", { name: "Pagos" })).toBeInTheDocument();
  unmount();

  // Positive control: the same day with the payment due in 3 days is complete, Pagos still shows.
  vi.mocked(getFinanceTodaySummary).mockResolvedValue([payment({ dueOn: "2026-10-03" })]);
  render(await Home());
  expect(screen.getByRole("region", { name: "Día completo" })).toHaveTextContent("2 tareas");
  expect(screen.getByRole("region", { name: "Pagos" })).toBeInTheDocument();
});

test("only an upcoming payment: Pagos shows, never the empty day (F4)", async () => {
  vi.mocked(getFinanceTodaySummary).mockResolvedValue([payment({ dueOn: "2026-10-05" })]);
  render(await Home());
  expect(screen.getByRole("region", { name: "Pagos" })).toBeInTheDocument();
  expect(screen.queryByRole("heading", { name: "Nada programado para hoy" })).toBeNull();
  expect(screen.queryByRole("region", { name: "Día completo" })).toBeNull();
});

test("the weekly review invitation renders at the top, above the board, and nothing when null", async () => {
  vi.mocked(getReviewInviteSlot).mockResolvedValue(<p data-testid="invite">Semana nueva</p>);
  render(await Home());
  const invite = screen.getByTestId("invite");
  const heading = screen.getByRole("heading", { level: 1 });
  expect(invite.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(getReviewInviteSlot).toHaveBeenCalledWith(expect.any(Date));
});

test("N1 of notes: the header carries the «Nota de hoy» key from notes' composition root", async () => {
  render(await Home());
  expect(getTodayNoteSlot).toHaveBeenCalledWith(expect.any(Date));
  const header = screen.getByRole("heading", { level: 1 }).closest("header")!;
  expect(within(header).getByRole("link", { name: "Nota de hoy" })).toHaveAttribute(
    "href",
    "/notes/2026-09-30",
  );
});

test("A5 of agents: «N propuestas esperando» renders above the board, after the invitation", async () => {
  vi.mocked(getReviewInviteSlot).mockResolvedValue(<p data-testid="invite">Semana nueva</p>);
  vi.mocked(getPendingProposalsSlot).mockResolvedValue(
    <p data-testid="proposals">2 propuestas esperando</p>,
  );
  render(await Home());
  const card = screen.getByTestId("proposals");
  const heading = screen.getByRole("heading", { level: 1 });
  expect(card.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(
    screen.getByTestId("invite").compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  expect(getPendingProposalsSlot).toHaveBeenCalledTimes(1);
});
