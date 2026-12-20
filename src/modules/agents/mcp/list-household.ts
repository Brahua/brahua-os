import { z } from "zod";
import { selectHouseholdForAgents } from "@/modules/household/contracts";
import { defineAgentTool } from "../define-agent-tool";
import { READ_SCOPE } from "../scopes";

export const listHouseholdTool = defineAgentTool({
  name: "list_household",
  title: "Hogar",
  description:
    "The shopping list (to buy and bought) and the pending cleaning tasks with zone and frequency.",
  scope: READ_SCOPE,
  input: z.object({}),
  run: async (_input, { db }) => selectHouseholdForAgents(db),
});
