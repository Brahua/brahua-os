// Input pieces shared by the agents' write tools: the self-declared agent name and texts. A title
// or a line is normalized like names and refuses invisible characters; Markdown keeps its line
// breaks and tabs but refuses every other control or format character.
import { z } from "zod";
import { hasInvisibleCharacters, normalizeName } from "@/lib/text";
import { AGENT_NAMES } from "../agents-constants";

/**
 * 1–`max` characters counted as Postgres' `char_length` counts them (code points, not UTF-16
 * units), so the CHECKs and Zod agree on what «120» means (security review of A4, L3).
 */
const withinLength = (max: number) =>
  z.string().refine((value) => {
    const length = [...value].length;
    return length >= 1 && length <= max;
  }, `1–${max} characters`);

export const agentNameInput = z
  .enum(AGENT_NAMES)
  .describe("Your own name: lab, music or alimentacion. Shown to the owner; sign every call.");

/** One line of text (a title, an option, the status line): 1–`max` characters once normalized. */
export const lineInput = (max: number) =>
  z
    .string()
    .refine((value) => !hasInvisibleCharacters(value), "invisible characters")
    .transform(normalizeName)
    .pipe(withinLength(max));

// Control and format characters (bidi overrides, zero-width spaces…) other than tab, line feed,
// carriage return and the joiners emoji need: invisible in the owner's inbox (A5) or rejected by
// Postgres (NUL).
const CONTROL = /(?![\t\n\r\u200C\u200D])[\p{Cc}\p{Cf}]/u;

/** Markdown: 1–`max` characters once trimmed; line breaks kept. */
export const markdownInput = (max: number) =>
  z
    .string()
    .refine((value) => !CONTROL.test(value), "control characters")
    .transform((value) => value.normalize("NFC").trim())
    .pipe(withinLength(max));
