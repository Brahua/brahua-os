// Input pieces shared by the agents' write tools: the self-declared agent name and texts. A title
// or a line is normalized like names and refuses invisible characters; Markdown keeps its line
// breaks and tabs but refuses NUL and the other control characters (Postgres rejects NUL).
import { z } from "zod";
import { hasInvisibleCharacters, normalizeName } from "@/lib/text";
import { AGENT_NAMES } from "../agents-constants";

export const agentNameInput = z
  .enum(AGENT_NAMES)
  .describe("Your own name: lab, music or alimentacion. Shown to the owner; sign every call.");

/** One line of text (a title, an option, the status line): 1–`max` characters once normalized. */
export const lineInput = (max: number) =>
  z
    .string()
    .refine((value) => !hasInvisibleCharacters(value), "invisible characters")
    .transform(normalizeName)
    .pipe(z.string().min(1).max(max));

// Control characters other than tab, line feed and carriage return.
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;

/** Markdown: 1–`max` characters once trimmed; line breaks kept. */
export const markdownInput = (max: number) =>
  z
    .string()
    .refine((value) => !CONTROL.test(value), "control characters")
    .transform((value) => value.normalize("NFC").trim())
    .pipe(z.string().min(1).max(max));
