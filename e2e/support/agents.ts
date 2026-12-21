// Shared helpers for the agents spec (the module's one E2E, A5).
//
// /agents lists EVERY proposal, and since A5 "/" shows a card while any is pending: a proposal left
// pending would show on a board test's "/". So every agents test is tagged `@today-tasks` (its
// shared tasks lock keeps the board tests, which take it exclusively, from running meanwhile; it is
// taken FIRST), holds the agents lock (exclusive, so the agents tests don't see each other's
// proposals) and starts and ends with no proposals and no agent status at all. Nothing else in the
// suite writes them.
import { expect, type Page } from "@playwright/test";
import { eq } from "drizzle-orm";
import { Client } from "pg";
import { createDb } from "@/lib/db";
import type { AgentName } from "@/modules/agents/agents-constants";
import { agentProposals, agentStatus } from "@/modules/agents/db/schema";
import { testDatabaseUrl } from "../../tests/integration/helpers";
import { tasksTest } from "./today-tasks";

const CLIENT = "https://agents.example/e2e/client.json";

async function withDb<T>(run: (db: ReturnType<typeof createDb>) => Promise<T>): Promise<T> {
  const db = createDb(testDatabaseUrl());
  try {
    return await run(db);
  } finally {
    await db.$client.end();
  }
}

/** No proposals and no agent status (nothing references them). */
export function clearAgents() {
  return withDb(async (db) => {
    await db.delete(agentProposals);
    await db.delete(agentStatus);
  });
}

/** `test` of the spec: the agents lock and a clean slate before and after each test. */
export const test = tasksTest.extend<{ agentsData: void }>({
  agentsData: [
    async ({ todayTasksLock }, provide) => {
      // Lock order: the (shared) tasks lock first. Only a dependency: naming the fixture makes
      // Playwright set it up before this one; its value is unused.
      void todayTasksLock;
      const client = new Client({ connectionString: testDatabaseUrl() });
      await client.connect();
      try {
        await client.query("select pg_advisory_lock(hashtext('e2e_agents'))");
        await clearAgents();
        try {
          await provide();
        } finally {
          // Also after a failed test.
          await clearAgents();
        }
      } finally {
        // Ending the session releases the lock.
        await client.end();
      }
    },
    { auto: true, timeout: 240_000 },
  ],
});

export { expect };

/** A pending proposal straight in the database. Returns its id. */
export function insertProposal(
  title: string,
  { agent = "lab", body = "Contexto." }: { agent?: AgentName; body?: string } = {},
): Promise<string> {
  return withDb(async (db) => {
    const [row] = await db
      .insert(agentProposals)
      .values({
        agentClientId: CLIENT,
        agent,
        title,
        body,
        options: ["Sí", "No"],
        recommendation: "Hacerlo.",
      })
      .returning({ id: agentProposals.id });
    return row.id;
  });
}

/** What an agent reported, straight in the database. */
export function insertStatus(agent: AgentName, state: "working" | "waiting", activity: string) {
  return withDb((db) =>
    db
      .insert(agentStatus)
      .values({ agent, agentClientId: CLIENT, state, activity, lastSeenAt: new Date() }),
  );
}

/** A proposal as stored. */
export function readProposal(id: string) {
  return withDb(async (db) => {
    const [row] = await db.select().from(agentProposals).where(eq(agentProposals.id, id));
    return row;
  });
}

/** Opens /agents and waits until it is hydrated (clicks reach React). */
export async function openAgents(page: Page) {
  await page.goto("/agents");
  await expect(page.getByRole("heading", { level: 1, name: "Agentes" })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-nav-shortcuts", "ready");
}
