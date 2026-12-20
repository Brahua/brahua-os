import { z } from "zod";
import { searchNotesForAgents } from "@/modules/notes/contracts";
import { defineAgentTool } from "../define-agent-tool";
import { READ_SCOPE } from "../scopes";

export const searchNotesTool = defineAgentTool({
  name: "search_notes",
  title: "Buscar en notas",
  description:
    "Full-text search in the owner's notes (Spanish-aware, prefixes match). Returns title, kind, day and the best excerpt of each note.",
  scope: READ_SCOPE,
  input: z.object({
    query: z.string().trim().min(2).max(200),
    limit: z.number().int().min(1).max(50).default(20),
  }),
  run: async ({ query, limit }, { db }) => searchNotesForAgents(db, { text: query, limit }),
});
