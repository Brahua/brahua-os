import AxeBuilder from "@axe-core/playwright";
import {
  expect,
  insertProposal,
  insertStatus,
  openAgents,
  readProposal,
  test,
} from "./support/agents";
import { afterSaveSettled } from "./support/saves";

// A5 of `agents`: the module's one E2E spec (CI budget). The owner approves one proposal and
// rejects another, each with a note, and the database holds what the agent will read through
// list_my_proposals; «Deshacer» puts a decision back. Every test holds the agents lock and the
// shared tasks lock (`@today-tasks`: a pending proposal shows on "/"), see e2e/support/agents.ts.

test("approve and reject with a note; Deshacer puts the decision back @today-tasks", async ({
  page,
}) => {
  await insertStatus("lab", "working", "Revisa Linear");
  const first = await insertProposal("Pausar pet-care hasta enero", {
    body: "Mira [el tablero](https://linear.example/board).",
  });
  const second = await insertProposal("Cambiar el plan de entreno", { agent: "music" });
  await openAgents(page);

  const strip = page.getByRole("region", { name: "Estado de los agentes" });
  const lab = strip.getByRole("listitem").filter({ hasText: "Lab" });
  await expect(lab).toContainText("Trabajando");
  await expect(lab).toContainText("Revisa Linear");

  // Approve the first with a note.
  await page.getByRole("button", { name: /Pausar pet-care hasta enero/ }).click();
  let sheet = page.getByRole("dialog", { name: "Pausar pet-care hasta enero" });
  await expect(sheet).toContainText("(https://linear.example/board)");
  const note = sheet.getByRole("textbox", { name: "Nota para el agente (opcional)" });
  await note.fill("Dale, en enero retomamos");
  await expect(note).toHaveValue("Dale, en enero retomamos");
  await sheet.getByRole("button", { name: "Aprobar" }).click();
  await expect(sheet).toBeHidden();
  // Focus goes to the proposal still waiting.
  await expect(page.getByRole("button", { name: /Cambiar el plan de entreno/ })).toBeFocused();
  await expect.poll(async () => (await readProposal(first))?.status).toBe("approved");
  expect((await readProposal(first))?.ownerNote).toBe("Dale, en enero retomamos");
  const history = page.getByRole("list", { name: "Historial" });
  await expect(history.getByRole("button", { name: /Pausar pet-care/ })).toContainText("Aprobada");

  // Deshacer: back to the inbox, without note or date.
  await page.getByRole("button", { name: "Deshacer" }).click();
  await expect.poll(async () => (await readProposal(first))?.status).toBe("pending");
  expect(await readProposal(first)).toMatchObject({ ownerNote: null, decidedAt: null });
  const inbox = page.getByRole("list", { name: /Bandeja/ });
  await expect(inbox.getByRole("button")).toHaveCount(2);
  // Focus goes to the row back in the inbox (not the one leaving the history).
  await expect(inbox.getByRole("button", { name: /Pausar pet-care/ })).toBeFocused();

  // Reject the second with a note.
  await page.getByRole("button", { name: /Cambiar el plan de entreno/ }).click();
  sheet = page.getByRole("dialog", { name: "Cambiar el plan de entreno" });
  const rejectNote = sheet.getByRole("textbox", { name: "Nota para el agente (opcional)" });
  await rejectNote.fill("Ahora no");
  await expect(rejectNote).toHaveValue("Ahora no");
  await sheet.getByRole("button", { name: "Rechazar" }).click();
  await expect(sheet).toBeHidden();
  await expect.poll(async () => (await readProposal(second))?.status).toBe("rejected");
  expect((await readProposal(second))?.ownerNote).toBe("Ahora no");

  // Approve the last one waiting: focus goes to the inbox heading.
  await inbox.getByRole("button", { name: /Pausar pet-care/ }).click();
  sheet = page.getByRole("dialog", { name: "Pausar pet-care hasta enero" });
  await sheet.getByRole("button", { name: "Aprobar" }).click();
  await expect(sheet).toBeHidden();
  await expect(page.getByRole("heading", { level: 2, name: /Bandeja/ })).toBeFocused();

  await afterSaveSettled(page);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});

// The card on Hoy (part B) while a proposal waits, and gone once it is decided. The agents lock
// means this test's proposal is the only one; `@today-tasks` keeps the board tests away meanwhile.
test("the Hoy card appears with a pending proposal and goes once it is decided @today-tasks", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("data-nav-shortcuts", "ready");
  // Control: no proposal, no card.
  await expect(page.getByRole("heading", { name: /propuestas? esperando/ })).toHaveCount(0);

  await insertProposal("Revisar el presupuesto de enero");
  await page.reload();
  const card = page.getByRole("region", { name: "1 propuesta esperando" });
  await expect(card).toBeVisible();
  const link = card.getByRole("link", { name: "Ver la propuesta" });
  await expect(link).toHaveAttribute("href", "/agents");
  await link.click();
  await expect(page.getByRole("heading", { level: 1, name: "Agentes" })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-nav-shortcuts", "ready");

  await page.getByRole("button", { name: /Revisar el presupuesto de enero/ }).click();
  const sheet = page.getByRole("dialog", { name: "Revisar el presupuesto de enero" });
  await sheet.getByRole("button", { name: "Rechazar" }).click();
  await expect(sheet).toBeHidden();

  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("data-nav-shortcuts", "ready");
  await expect(page.getByRole("region", { name: /propuestas? esperando/ })).toHaveCount(0);
});
