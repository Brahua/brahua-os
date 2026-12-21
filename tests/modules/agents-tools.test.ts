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
  test("are the spec's tools (v1.1: no create_task, brand work lives in Linear)", () => {
    expect([...byName.keys()].sort()).toEqual(
      [
        "get_health_summary",
        "get_project",
        "get_today",
        "list_goals",
        "list_habits",
        "list_household",
        "list_my_proposals",
        "create_proposal",
        "withdraw_proposal",
        "set_status",
        "list_learning",
        "list_projects",
        "list_tasks",
        "search_notes",
      ].sort(),
    );
    expect(byName.size).toBe(AGENT_TOOLS.length);
  });

  test("each tool needs its spec scope and none mentions finance", () => {
    const writes: Record<string, string> = {
      create_proposal: "brahua:proposals.write",
      withdraw_proposal: "brahua:proposals.write",
      set_status: "brahua:status.write",
    };
    for (const tool of AGENT_TOOLS) {
      expect(tool.scope, tool.name).toBe(writes[tool.name] ?? "brahua:read");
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

  test("the writes are signed by a known agent and bound their texts", () => {
    const base = {
      agent: "lab",
      title: "Pausar pet-care",
      body: "Contexto\n\n- uno",
      recommendation: "Pausar",
    };
    expect(parse("create_proposal", base)).toBe(true);
    expect(byName.get("create_proposal")!.input.parse(base)).toMatchObject({ options: [] });
    expect(parse("create_proposal", { ...base, agent: "jarvis" })).toBe(false);
    expect(parse("create_proposal", { ...base, agent: undefined })).toBe(false);
    expect(parse("create_proposal", { ...base, title: "x".repeat(121) })).toBe(false);
    // Lengths count characters as Postgres does (code points): 120 emoji fit, 121 don't.
    expect(parse("create_proposal", { ...base, title: "🎧".repeat(120) })).toBe(true);
    expect(parse("create_proposal", { ...base, title: "🎧".repeat(121) })).toBe(false);
    // Bidi overrides and zero-width spaces are refused in Markdown too; emoji joiners are fine.
    expect(parse("create_proposal", { ...base, body: "orden \u202E invertido" })).toBe(false);
    expect(parse("create_proposal", { ...base, body: "familia 👨\u200D👩\u200D👧" })).toBe(true);
    expect(parse("create_proposal", { ...base, title: "con\u200Bespacio" })).toBe(false);
    expect(parse("create_proposal", { ...base, body: "nulo \u0000" })).toBe(false);
    expect(parse("create_proposal", { ...base, options: ["a", "b", "c", "d"] })).toBe(false);
    expect(parse("create_proposal", { ...base, options: ["x".repeat(201)] })).toBe(false);
    expect(parse("create_proposal", { ...base, ifNotDone: " " })).toBe(false);
    // Markdown keeps its line breaks; a title is normalized like names.
    expect(
      byName.get("create_proposal")!.input.parse({ ...base, title: "  Pausar   pet-care " }),
    ).toMatchObject({ title: "Pausar pet-care", body: "Contexto\n\n- uno" });

    expect(
      parse("withdraw_proposal", { agent: "music", id: "00000000-0000-4000-8000-000000000000" }),
    ).toBe(true);
    expect(parse("withdraw_proposal", { agent: "music", id: "1" })).toBe(false);
    expect(parse("list_my_proposals", { agent: "lab", status: "approved" })).toBe(true);
    expect(parse("list_my_proposals", { agent: "lab", limit: 51 })).toBe(false);
    expect(parse("list_my_proposals", {})).toBe(false);
    expect(parse("set_status", { agent: "alimentacion", state: "working", activity: "menú" })).toBe(
      true,
    );
    expect(parse("set_status", { agent: "lab", state: "sleeping" })).toBe(false);
    expect(parse("set_status", { agent: "lab", state: "working", activity: "x".repeat(81) })).toBe(
      false,
    );
  });
});
