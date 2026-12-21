// SPEC-agents A3: the agents' MCP endpoint over the real Better Auth (jwt + mcp plugins) and the
// test database. Tokens are signed by the auth instance's own JWKS, as the token endpoint does;
// requests use the stateless JSON-RPC form (`tools/list`, `tools/call`).
import { beforeEach, describe, expect, test, vi } from "vitest";
import { createAgentsMcpHandler } from "@/lib/agents-mcp";
import { mcpResource } from "@/lib/agents-oauth";
import { createAuth, type Auth } from "@/lib/auth";
import { resolveAuthEnv } from "@/lib/auth-env";
import { agentProposals } from "@/modules/agents/db/schema";
import { READ_SCOPE } from "@/modules/agents/scopes";
import { AGENT_TOOLS } from "@/modules/agents/tools";
import { lifeAreas } from "@/modules/core/db/schema";
import { goals, weeklyObjectives } from "@/modules/goals/db/schema";
import { habits } from "@/modules/habits/db/schema";
import { healthSessions } from "@/modules/health/db/schema";
import { householdProducts } from "@/modules/household/db/schema";
import { learningTracks } from "@/modules/learning/db/schema";
import { notes } from "@/modules/notes/db/schema";
import { financeExpenses, financeRecurringPayments } from "@/modules/finance/db/schema";
import { projects } from "@/modules/projects/db/schema";
import { tasks } from "@/modules/tasks/db/schema";
import { authOauthConsents } from "@/modules/core/db/auth-oauth-schema";
import { grantConsent } from "./agent-consent";
import { testDb } from "./test-db";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/db")>()),
  getDb: () => testDb,
}));

const BASE_URL = "http://localhost:3417";
const RESOURCE = mcpResource(BASE_URL);
const CLIENT_ID = "https://agents.example/lab/client.json";
const ENV = {
  BETTER_AUTH_SECRET: "test-secret-that-is-at-least-32-characters-long",
  BETTER_AUTH_URL: BASE_URL,
  OWNER_EMAIL: "owner@example.com",
  NODE_ENV: "test",
};

/** The tools' clock: Wednesday 16 December 2026, 10:00 in Lima (tokens use the real time). */
const NOW = new Date("2026-12-16T15:00:00Z");
const TODAY = "2026-12-16";

let auth: Auth;
let handler: (request: Request) => Promise<Response>;

beforeEach(async () => {
  await grantConsent(testDb, CLIENT_ID);
  auth = createAuth(testDb, resolveAuthEnv(ENV));
  handler = createAgentsMcpHandler({ auth, db: testDb, baseURL: BASE_URL, now: () => NOW });
});

let areaCounter = 0;
async function area(name = "Trabajo") {
  const [row] = await testDb
    .insert(lifeAreas)
    .values({ slug: `area-${++areaCounter}`, name, icon: "briefcase", color: "work" })
    .returning();
  return row;
}

const titles = (result: { tasks: { title: string }[] }) => result.tasks.map((task) => task.title);

/** An access token as the token endpoint issues it, with overridable claims. */
async function accessToken(claims: Record<string, unknown> = {}): Promise<string> {
  const { baseURL: issuer } = await auth.$context;
  const now = Math.floor(Date.now() / 1000);
  const { token } = (await auth.api.signJWT({
    body: {
      payload: {
        iss: issuer,
        aud: RESOURCE,
        sub: "owner-id",
        azp: CLIENT_ID,
        scope: "openid brahua:read",
        iat: now,
        exp: now + 600,
        ...claims,
      },
    },
  })) as { token: string };
  return token;
}

let rpcId = 0;
function rpc(method: string, params: unknown, token?: string) {
  return handler(
    new Request(`${BASE_URL}/api/mcp`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method, params }),
    }),
  );
}

/** The JSON-RPC message of a response (plain JSON or a single SSE event). */
async function message(response: Response): Promise<{
  result?: { tools?: { name: string }[]; content?: { text: string }[]; isError?: boolean };
  error?: { code: number; message: string };
}> {
  const text = await response.text();
  const data = text.includes("data:")
    ? text
        .split("\n")
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice(5))
        .join("")
    : text;
  return JSON.parse(data);
}

async function callTool(name: string, args: Record<string, unknown>, token: string) {
  const response = await rpc("tools/call", { name, arguments: args }, token);
  expect(response.status).toBe(200);
  const { result } = await message(response);
  return {
    isError: result?.isError ?? false,
    text: result?.content?.[0]?.text ?? "",
    json: () => JSON.parse(result?.content?.[0]?.text ?? "null"),
  };
}

describe("agents MCP: who gets in (A3)", () => {
  test("without a token: 401 with the RFC 9728 challenge pointing at the resource metadata", async () => {
    const response = await rpc("tools/list", {});
    expect(response.status).toBe(401);
    const challenge = response.headers.get("www-authenticate") ?? "";
    expect(challenge).toMatch(/^Bearer /);
    expect(challenge).toContain("resource_metadata=");
    expect(challenge).toContain("/.well-known/oauth-protected-resource");
    // Every agent scope is asked for at connection time (Claude Code requests what it reads here),
    // plus `offline_access`: without it the client gets no refresh token.
    expect(challenge).toMatch(
      /scope="brahua:read brahua:proposals\.write brahua:status\.write offline_access"/,
    );
  });

  test("a token without brahua:read: 403 insufficient_scope", async () => {
    const response = await rpc("tools/list", {}, await accessToken({ scope: "openid" }));
    expect(response.status).toBe(403);
    expect(response.headers.get("www-authenticate") ?? "").toContain("insufficient_scope");
  });

  test("once the owner revokes the agent, its unexpired token gets a 401 with the challenge", async () => {
    const token = await accessToken();
    // Positive control: while the consent exists, the token gets in.
    expect((await rpc("tools/list", {}, token)).status).toBe(200);

    await testDb.delete(authOauthConsents);

    const response = await rpc("tools/list", {}, token);
    expect(response.status).toBe(401);
    const challenge = response.headers.get("www-authenticate") ?? "";
    expect(challenge).toContain('error="invalid_token"');
    expect(challenge).toContain("/.well-known/oauth-protected-resource/api/mcp");
    expect(challenge).toContain("offline_access");
  });

  test("a token for another user or another agent than the consent names gets a 401", async () => {
    expect((await rpc("tools/list", {}, await accessToken({ sub: "someone-else" }))).status).toBe(
      401,
    );
    const other = await accessToken({ azp: "https://agents.example/music/client.json" });
    expect((await rpc("tools/list", {}, other)).status).toBe(401);
  });

  test("a token wider than the consent only uses what the consent still grants", async () => {
    await testDb.delete(authOauthConsents);
    await grantConsent(testDb, CLIENT_ID, ["openid"]);
    // The token says brahua:read, but the owner's consent no longer does.
    const response = await rpc("tools/list", {}, await accessToken());
    expect(response.status).toBe(403);
    const challenge = response.headers.get("www-authenticate") ?? "";
    expect(challenge).toContain("insufficient_scope");
    expect(challenge).toContain("/.well-known/oauth-protected-resource/api/mcp");
  });

  test("a token for another audience, or expired, or forged, is refused", async () => {
    const other = await accessToken({ aud: "https://elsewhere.example/api" });
    expect((await rpc("tools/list", {}, other)).status).toBe(401);
    const expired = await accessToken({ exp: Math.floor(Date.now() / 1000) - 60 });
    expect((await rpc("tools/list", {}, expired)).status).toBe(401);
    const valid = await accessToken();
    const [header, , signature] = valid.split(".");
    const payload = Buffer.from(
      JSON.stringify({ iss: "x", aud: RESOURCE, scope: "brahua:read", exp: 9_999_999_999 }),
    ).toString("base64url");
    expect((await rpc("tools/list", {}, `${header}.${payload}.${signature}`)).status).toBe(401);
    // Positive control: the unaltered token gets in.
    expect((await rpc("tools/list", {}, valid)).status).toBe(200);
  });
});

describe("agents MCP: the read tools (A3)", () => {
  test("lists every registered tool, and only those", async () => {
    const { result } = await message(await rpc("tools/list", {}, await accessToken()));
    expect(result?.tools?.map((tool) => tool.name).sort()).toEqual(
      AGENT_TOOLS.map((tool) => tool.name).sort(),
    );
  });

  test("list_projects returns the real projects with their progress", async () => {
    const work = await area();
    const [project] = await testDb
      .insert(projects)
      .values({ name: "brahua-os", lifeAreaId: work.id, status: "active" })
      .returning();
    await testDb.insert(tasks).values([
      { title: "Hecha", projectId: project.id, doneAt: new Date() },
      { title: "Pendiente", projectId: project.id },
    ]);

    const result = await callTool("list_projects", {}, await accessToken());

    expect(result.isError).toBe(false);
    expect(result.json()).toEqual({
      projects: [
        expect.objectContaining({
          id: project.id,
          name: "brahua-os",
          status: "active",
          area: "Trabajo",
          progress: 50,
        }),
      ],
    });
    const paused = await callTool("list_projects", { statuses: ["paused"] }, await accessToken());
    expect(paused.json()).toEqual({ projects: [] });
  });

  test("get_project includes its pending tasks; a missing one is null", async () => {
    const work = await area();
    const [project] = await testDb
      .insert(projects)
      .values({ name: "brahua-os", lifeAreaId: work.id })
      .returning();
    await testDb.insert(tasks).values({ title: "Conectar Lab", projectId: project.id });
    const token = await accessToken();

    const found = (await callTool("get_project", { id: project.id }, token)).json();
    expect(found.project.pendingTasks.map((task: { title: string }) => task.title)).toEqual([
      "Conectar Lab",
    ]);
    const missing = await callTool(
      "get_project",
      { id: "00000000-0000-4000-8000-000000000000" },
      token,
    );
    expect(missing.json()).toEqual({ project: null });
  });

  test("invalid arguments are a tool error and never reach the database", async () => {
    const result = await callTool("get_project", { id: "not-a-uuid" }, await accessToken());
    expect(result.isError).toBe(true);
  });

  test("list_tasks pages through the inbox", async () => {
    await testDb.insert(tasks).values(
      Array.from({ length: 3 }, (_, index) => ({
        title: `Captura ${index}`,
        createdAt: new Date(Date.UTC(2026, 11, 1, index)),
      })),
    );
    const token = await accessToken();
    const first = (await callTool("list_tasks", { inbox: true, limit: 2 }, token)).json();
    expect(first.tasks.map((task: { title: string }) => task.title)).toEqual([
      "Captura 2",
      "Captura 1",
    ]);
    expect(first.nextOffset).toBe(2);
    const second = (
      await callTool("list_tasks", { inbox: true, limit: 2, offset: first.nextOffset }, token)
    ).json();
    expect(second).toEqual({
      tasks: [expect.objectContaining({ title: "Captura 0" })],
      nextOffset: null,
    });
  });

  test("every read tool answers on an empty database without an error", async () => {
    const token = await accessToken();
    const empty: Record<string, Record<string, unknown>> = {
      get_project: { id: "00000000-0000-4000-8000-000000000000" },
      search_notes: { query: "ideas" },
      list_my_proposals: { agent: "lab" },
    };
    const failed: string[] = [];
    // The reads (this token carries brahua:read only; the writes are agents-mcp-write.test.ts).
    for (const tool of READS) {
      const result = await callTool(tool.name, empty[tool.name] ?? {}, token);
      if (result.isError) failed.push(`${tool.name}: ${result.text}`);
    }
    expect(failed).toEqual([]);
  });

  test("no tool ever returns finance data (SPEC-agents «Límites»)", async () => {
    // A payment due today and an expense today, with values no other module could produce.
    const today = TODAY;
    const seeded = await seedEveryModule();
    const [payment] = await testDb
      .insert(financeRecurringPayments)
      .values({
        name: "CANARIO-FINANZAS",
        amountCents: 987_654,
        currency: "PEN",
        cycle: "monthly",
        dayOfMonth: Number(today.slice(8, 10)),
        startDate: "2026-01-01",
      })
      .returning();
    await testDb.insert(financeExpenses).values({
      amountCents: 987_654,
      currency: "PEN",
      spentOn: today,
      description: "CANARIO-GASTO",
    });
    // Positive control: finance's own contract does see it (so the check below can fail).
    const { selectFinanceTodaySummary } = await import("@/modules/finance/contracts");
    expect(JSON.stringify(await selectFinanceTodaySummary(testDb, NOW))).toContain(payment.name);
    const token = await accessToken();
    const args: Record<string, Record<string, unknown>> = {
      get_project: { id: seeded.projectId },
      search_notes: { query: "semilla" },
      list_tasks: { includeDone: true },
      list_my_proposals: { agent: "lab" },
    };
    const leaks: string[] = [];
    const empty: string[] = [];
    // The reads (this token carries brahua:read only; the writes are agents-mcp-write.test.ts).
    for (const tool of READS) {
      const { text } = await callTool(tool.name, args[tool.name] ?? {}, token);
      if (/CANARIO|987654|9876[.,]54/i.test(text)) leaks.push(tool.name);
      // Every tool answered with real rows: an empty answer could not leak anything.
      if (!/SEMILLA|"minutes":60/.test(text)) empty.push(tool.name);
    }
    expect(leaks).toEqual([]);
    expect(empty).toEqual([]);
  });
});

const READS = AGENT_TOOLS.filter((tool) => tool.scope === READ_SCOPE);

/** One live row per module, each named «SEMILLA …», all relevant on TODAY. */
async function seedEveryModule() {
  await testDb.insert(agentProposals).values({
    agentClientId: CLIENT_ID,
    agent: "lab",
    title: "SEMILLA propuesta",
    body: "contexto",
    recommendation: "hacerlo",
  });
  const work = await area("SEMILLA área");
  const [project] = await testDb
    .insert(projects)
    .values({ name: "SEMILLA proyecto", lifeAreaId: work.id, status: "active", dueDate: TODAY })
    .returning();
  await testDb
    .insert(tasks)
    .values({ title: "SEMILLA tarea", projectId: project.id, dueDate: TODAY });
  await testDb.insert(habits).values({
    name: "SEMILLA hábito",
    measure: "check",
    frequency: "daily",
    startDate: "2026-11-01",
    sortOrder: 0,
  });
  await testDb.insert(goals).values({
    title: "SEMILLA meta",
    periodKind: "year",
    year: 2026,
    sourceKind: "manual",
    target: 10,
    unit: "libros",
    position: 0,
  });
  await testDb
    .insert(weeklyObjectives)
    .values({ weekStart: "2026-12-14", text: "SEMILLA objetivo" });
  await testDb
    .insert(learningTracks)
    .values({ title: "SEMILLA curso", kind: "course", position: 0 });
  await testDb.insert(notes).values({ kind: "page", title: "SEMILLA nota", body: "semilla" });
  await testDb
    .insert(householdProducts)
    .values({ name: "SEMILLA leche", nameKey: "semilla leche", status: "needed" });
  await testDb.insert(healthSessions).values({
    startedAt: new Date("2026-12-15T15:00:00Z"),
    endedAt: new Date("2026-12-15T16:00:00Z"),
  });
  return { projectId: project.id };
}

describe("agents MCP: what each read leaves out (A3)", () => {
  test("list_tasks: deleted tasks and tasks of a deleted project never appear; filters by Lima day", async () => {
    const work = await area();
    const [live, gone] = await testDb
      .insert(projects)
      .values([
        { name: "Vivo", lifeAreaId: work.id },
        { name: "Borrado", lifeAreaId: work.id, deletedAt: NOW },
      ])
      .returning();
    await testDb.insert(tasks).values([
      { title: "Bandeja", createdAt: new Date("2026-12-10T12:00:00Z") },
      { title: "Borrada", deletedAt: NOW },
      { title: "De proyecto borrado", projectId: gone.id },
      { title: "Hecha hoy 00:00", doneAt: new Date("2026-12-16T05:00:00Z") },
      { title: "Hecha ayer 23:59", doneAt: new Date("2026-12-16T04:59:59Z") },
      { title: "Vence hoy", projectId: live.id, dueDate: TODAY },
      { title: "Vence mañana", projectId: live.id, dueDate: "2026-12-17" },
    ]);
    const token = await accessToken();
    const call = async (args: Record<string, unknown>) =>
      (await callTool("list_tasks", args, token)).json();

    const all = titles(await call({ includeDone: true }));
    expect(all).not.toContain("Borrada");
    expect(all).not.toContain("De proyecto borrado");
    expect(all).toContain("Hecha hoy 00:00");
    expect(titles(await call({ inbox: true, includeDone: true }))).toEqual(["Bandeja"]);
    expect(titles(await call({ doneSince: TODAY }))).toEqual(["Hecha hoy 00:00"]);
    expect(titles(await call({ dueBefore: TODAY, includeDone: true }))).toEqual(["Vence hoy"]);
    expect(titles(await call({ projectId: live.id })).sort()).toEqual([
      "Vence hoy",
      "Vence mañana",
    ]);
  });

  test("get_project: a deleted project is null", async () => {
    const [project] = await testDb
      .insert(projects)
      .values({ name: "Borrado", lifeAreaId: (await area()).id, deletedAt: NOW })
      .returning();
    const result = await callTool("get_project", { id: project.id }, await accessToken());
    expect(result.json()).toEqual({ project: null });
  });

  test("list_goals: this period's goals and the week's objective; never archived or past ones", async () => {
    await testDb.insert(goals).values([
      {
        title: "Activa",
        periodKind: "year",
        year: 2026,
        sourceKind: "manual",
        target: 10,
        unit: "libros",
        position: 0,
      },
      {
        title: "Archivada",
        periodKind: "year",
        year: 2026,
        sourceKind: "manual",
        target: 10,
        unit: "libros",
        position: 1,
        status: "archived",
      },
      {
        title: "Del año pasado",
        periodKind: "year",
        year: 2025,
        sourceKind: "manual",
        target: 10,
        unit: "libros",
        position: 2,
      },
      {
        title: "Borrada",
        periodKind: "year",
        year: 2026,
        sourceKind: "manual",
        target: 10,
        unit: "libros",
        position: 3,
        deletedAt: NOW,
      },
    ]);
    await testDb
      .insert(weeklyObjectives)
      .values({ weekStart: "2026-12-14", text: "Conectar a Lab" });

    const result = (await callTool("list_goals", {}, await accessToken())).json();

    expect(result.goals.map((goal: { title: string }) => goal.title)).toEqual(["Activa"]);
    expect(result.goals[0]).toMatchObject({ period: "2026", value: 0, target: 10 });
    expect(result.weeklyObjective).toBe("Conectar a Lab");
  });

  test("search_notes: a deleted note is never found", async () => {
    await testDb.insert(notes).values([
      { kind: "page", title: "Ideas", body: "una canción nueva" },
      { kind: "page", title: "Vieja", body: "otra canción", deletedAt: NOW },
    ]);
    const result = (
      await callTool("search_notes", { query: "canción" }, await accessToken())
    ).json();
    expect(result.notes.map((note: { title: string }) => note.title)).toEqual(["Ideas"]);
  });

  test("list_household: what is on the list, to buy first; never the catalog", async () => {
    await testDb.insert(householdProducts).values([
      { name: "Arroz", nameKey: "arroz", status: "bought", boughtAt: NOW },
      { name: "Leche", nameKey: "leche", status: "needed" },
      { name: "Sal", nameKey: "sal", status: "idle" },
    ]);
    const result = (await callTool("list_household", {}, await accessToken())).json();
    expect(
      result.shopping.map((item: { name: string; bought: boolean }) => [item.name, item.bought]),
    ).toEqual([
      ["Leche", false],
      ["Arroz", true],
    ]);
  });

  test("get_health_summary: whole weeks back to the Monday 3 weeks ago; no deleted or open sessions", async () => {
    await testDb.insert(healthSessions).values([
      // Monday 14 December, 10:00–11:00 in Lima.
      { startedAt: new Date("2026-12-14T15:00:00Z"), endedAt: new Date("2026-12-14T16:00:00Z") },
      // Monday 23 November, 00:30 in Lima: the first day of the window.
      { startedAt: new Date("2026-11-23T05:30:00Z"), endedAt: new Date("2026-11-23T06:15:00Z") },
      // Sunday 22 November, 23:30 in Lima: just before it.
      { startedAt: new Date("2026-11-23T04:30:00Z"), endedAt: new Date("2026-11-23T05:00:00Z") },
      {
        startedAt: new Date("2026-12-15T15:00:00Z"),
        endedAt: new Date("2026-12-15T16:00:00Z"),
        deletedAt: NOW,
      },
      { startedAt: new Date("2026-12-16T14:00:00Z") },
    ]);
    const result = (await callTool("get_health_summary", {}, await accessToken())).json();
    expect(result.since).toBe("2026-11-23T05:00:00.000Z");
    expect(result.sessions).toEqual([
      { day: "2026-12-14", routine: null, minutes: 60, newRecords: 0 },
      { day: "2026-11-23", routine: null, minutes: 45, newRecords: 0 },
    ]);
    expect(result.perWeek).toEqual([
      { weekStart: "2026-12-14", sessions: 1 },
      { weekStart: "2026-11-23", sessions: 1 },
    ]);
  });
});
