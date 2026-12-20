// What `household` offers other modules. Only `agents` reads it (SPEC-agents, A3): the shopping
// list and the pending cleaning, compact. Server only; trusts its caller (the MCP route checks the
// agent's token).
import "server-only";
import type { Database } from "@/lib/db";
import { selectTasksByTag } from "@/modules/tasks/contracts";
import { CLEANING_TAG } from "./cleaning";
import { toCleaningItem } from "./cleaning-view";
import { selectProducts } from "./products";

export type HouseholdForAgents = {
  /** Products on the list: still to buy, then already bought. */
  shopping: {
    id: string;
    name: string;
    category: string;
    quantity: string | null;
    bought: boolean;
  }[];
  /** Pending cleaning tasks, the soonest first. */
  cleaning: {
    id: string;
    title: string;
    dueDate: string | null;
    zone: string | null;
    frequency: string | null;
  }[];
};

/** The shopping list and the pending cleaning. Two reads. */
export async function selectHouseholdForAgents(db: Database): Promise<HouseholdForAgents> {
  const [products, cleaning] = await Promise.all([
    selectProducts(db),
    selectTasksByTag(db, CLEANING_TAG),
  ]);
  return {
    shopping: products
      .filter((product) => product.status !== "idle")
      // Still to buy first (stable: by name inside each group, as the list reads them).
      .sort((a, b) => Number(a.status === "bought") - Number(b.status === "bought"))
      .map((product) => ({
        id: product.id,
        name: product.name,
        category: product.category,
        quantity: product.quantity,
        bought: product.status === "bought",
      })),
    cleaning: cleaning.map(toCleaningItem),
  };
}
