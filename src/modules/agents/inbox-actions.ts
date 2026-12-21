"use server";

// Server Actions of /agents (SPEC-agents v1.1 "Pantallas", A5): approve or reject a proposal with
// an optional note, and the exact «Deshacer» of that decision. Owner first, Zod, an ActionResult
// (ownerAction). The decision is stamped with this request's `now`; the undo carries that stamp
// back and reverts only a row that still holds it.
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { fail, ok, type ActionResult } from "@/lib/action-result";
import { getDb } from "@/lib/db";
import { ownerAction } from "@/lib/owner-action";
import { HOME_PATH } from "@/lib/routes";
import { AGENTS_PATH, DECISION_UNDO_WINDOW_MS, PROPOSAL_NOTE_MAX_LENGTH } from "./agents-constants";
import { AGENTS_PAGE_COPY } from "./agents-copy";
import { decideProposal, undoDecision, type DecisionStamp } from "./decisions";

// Control and format characters other than tab, line breaks and the joiners emoji need: invisible
// to the agent reading the note, or refused by Postgres (NUL). Same rule as the agents' Markdown.
const CONTROL = /(?![\t\n\r\u200C\u200D])[\p{Cc}\p{Cf}]/u;

/** Optional note: trimmed, empty means none, at most 1000 characters as Postgres counts them. */
const noteInput = z
  .string()
  .refine((value) => !CONTROL.test(value), "Quita los caracteres invisibles de la nota.")
  .transform((value) => value.normalize("NFC").trim())
  .refine(
    (value) => [...value].length <= PROPOSAL_NOTE_MAX_LENGTH,
    AGENTS_PAGE_COPY.noteTooLong(PROPOSAL_NOTE_MAX_LENGTH),
  )
  .transform((value) => (value === "" ? null : value))
  .nullish()
  .transform((value) => value ?? null);

const decision = z.enum(["approved", "rejected"]);

const decideInput = z.object({ id: z.guid(), decision, note: noteInput });

const undoInput = z.object({ id: z.guid(), decision, decidedAt: z.iso.datetime() });

function refresh() {
  revalidatePath(AGENTS_PATH);
  // Hoy's card counts the pending proposals.
  revalidatePath(HOME_PATH);
}

const decide = ownerAction(
  decideInput,
  async (data): Promise<ActionResult<DecisionStamp>> => {
    const stamp = await decideProposal(getDb(), data, new Date());
    if (!stamp) return fail(AGENTS_PAGE_COPY.notPending);
    refresh();
    return ok(stamp);
  },
  { name: "agents.decide" },
);

const undo = ownerAction(
  undoInput,
  async (data): Promise<ActionResult<null>> => {
    const now = new Date();
    if (now.getTime() - new Date(data.decidedAt).getTime() >= DECISION_UNDO_WINDOW_MS) {
      return fail(AGENTS_PAGE_COPY.undoExpired);
    }
    const undone = await undoDecision(getDb(), data, now);
    if (!undone) return fail(AGENTS_PAGE_COPY.changedMeanwhile);
    refresh();
    return ok(null);
  },
  { name: "agents.undo_decision" },
);

export async function decideProposalAction(input: unknown) {
  return decide(input);
}

export async function undoProposalDecisionAction(input: unknown) {
  return undo(input);
}
