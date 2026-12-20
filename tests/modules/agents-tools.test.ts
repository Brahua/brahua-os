// @vitest-environment node
// The registered tools against SPEC-agents' contract v1 (A3: the reads) and its limits: every
// read needs `brahua:read`, nothing names finance, and each input refuses what it should.
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, test, vi } from "vitest";
import { AGENT_TOOLS } from "@/modules/agents/tools";

vi.mock("server-only", () => ({}));

const byName = new Map(AGENT_TOOLS.map((tool) => [tool.name, tool]));
const parse = (name: string, input: unknown) => byName.get(name)!.input.safeParse(input).success;

describe("AGENT_TOOLS", () => {
  test("are the spec's reads (list_my_proposals arrives with proposals, A4)", () => {
    expect([...byName.keys()].sort()).toEqual(
      [
        "get_health_summary",
        "get_project",
        "get_today",
        "list_goals",
        "list_habits",
        "list_household",
        "list_learning",
        "list_projects",
        "list_tasks",
        "search_notes",
      ].sort(),
    );
    expect(byName.size).toBe(AGENT_TOOLS.length);
  });

  test("every read needs brahua:read and none mentions finance", () => {
    for (const tool of AGENT_TOOLS) {
      expect(tool.scope, tool.name).toBe("brahua:read");
      expect(`${tool.name} ${tool.title} ${tool.description}`, tool.name).not.toMatch(
        /financ|payment|expense|pago|gasto|monto/i,
      );
    }
  });

  test("no file of the agents module imports finance", async () => {
    const root = path.join(process.cwd(), "src/modules/agents");
    const files = (await readdir(root, { recursive: true })).filter((file) => file.endsWith(".ts"));
    expect(files.length).toBeGreaterThan(5);
    const offenders: string[] = [];
    for (const file of files) {
      if (
        /(from|import)\s*\(?\s*["'][^"']*finance/i.test(
          await readFile(path.join(root, file), "utf8"),
        )
      )
        offenders.push(file);
    }
    expect(offenders).toEqual([]);
  });
});

describe("tool inputs", () => {
  test("get_project takes a uuid only", () => {
    expect(parse("get_project", { id: "00000000-0000-4000-8000-000000000000" })).toBe(true);
    expect(parse("get_project", { id: "1; drop table" })).toBe(false);
    expect(parse("get_project", {})).toBe(false);
  });

  test("list_projects takes known statuses", () => {
    expect(parse("list_projects", {})).toBe(true);
    expect(parse("list_projects", { statuses: ["active", "paused"] })).toBe(true);
    expect(parse("list_projects", { statuses: ["deleted"] })).toBe(false);
  });

  test("list_tasks bounds its page and checks its days", () => {
    expect(parse("list_tasks", {})).toBe(true);
    expect(parse("list_tasks", { inbox: true, limit: 100, offset: 0 })).toBe(true);
    expect(parse("list_tasks", { limit: 101 })).toBe(false);
    expect(parse("list_tasks", { limit: 0 })).toBe(false);
    expect(parse("list_tasks", { offset: -1 })).toBe(false);
    expect(parse("list_tasks", { dueBefore: "2026-12-20" })).toBe(true);
    expect(parse("list_tasks", { dueBefore: "20/12/2026" })).toBe(false);
    expect(parse("list_tasks", { projectId: "x" })).toBe(false);
    const defaults = byName.get("list_tasks")!.input.parse({});
    expect(defaults).toMatchObject({ limit: 50, offset: 0 });
  });

  test("search_notes needs 2–200 characters and bounds its limit", () => {
    expect(parse("search_notes", { query: "ideas" })).toBe(true);
    expect(parse("search_notes", { query: " a " })).toBe(false);
    expect(parse("search_notes", { query: "x".repeat(201) })).toBe(false);
    expect(parse("search_notes", { query: "ideas", limit: 51 })).toBe(false);
  });

  test("tools without input accept an empty object", () => {
    for (const name of [
      "get_today",
      "list_goals",
      "list_learning",
      "list_habits",
      "get_health_summary",
      "list_household",
    ]) {
      expect(parse(name, {}), name).toBe(true);
    }
  });
});
