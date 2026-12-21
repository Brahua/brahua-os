// @vitest-environment node
// The ESLint guard of the agents' tools (security reviews of A3 M2 and A4 M1): a tool never reaches
// the database or finance by itself. Each probe is linted as if it were a file in agents/mcp; a
// legitimate tool is the positive control.
import { ESLint } from "eslint";
import { describe, expect, test } from "vitest";

const eslint = new ESLint({ cwd: process.cwd() });
const FILE = "src/modules/agents/mcp/zz-probe.ts";

async function errors(code: string): Promise<number> {
  const [result] = await eslint.lintText(code, { filePath: FILE });
  return result.messages.filter(
    (message) => message.severity === 2 && /restricted/.test(message.ruleId ?? ""),
  ).length;
}

describe("agents/mcp lint guard", () => {
  test("a tool that hands db to a contract passes", async () => {
    expect(
      await errors(
        'import type { Database } from "@/lib/db";\n' +
          'import { selectHouseholdForAgents } from "@/modules/household/contracts";\n' +
          "export const ok = (db: Database) => selectHouseholdForAgents(db);\n",
      ),
    ).toBe(0);
  }, 60_000);

  test.each([
    ['import { sql } from "drizzle-orm";\nexport const x = sql`1`;\n'],
    ['import { buildExport } from "@/lib/data-export";\nexport const x = buildExport;\n'],
    ['import { x } from "../../finance/contracts";\nexport const y = x;\n'],
    ['import { x } from "@/modules/finance/contracts";\nexport const y = x;\n'],
    ["export const f = (db: { execute(q: string): void }) => db.execute('select 1');\n"],
    ["export const f = (c: { db: { query: unknown } }) => c.db.query;\n"],
    ["export const f = (db: object) => { const d = db; return d; };\n"],
    ["export const f = ({ db: { $client } }: { db: { $client: unknown } }) => $client;\n"],
    ["export const f = (c: Record<string, unknown>) => c['db'];\n"],
    ['export const f = () => import("@/lib/db");\n'],
  ])(
    "refuses %s",
    async (code) => {
      expect(await errors(code)).toBeGreaterThan(0);
    },
    60_000,
  );
});
