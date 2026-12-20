// SPEC-agents A3: the agents' MCP endpoint over the real Better Auth (jwt + mcp plugins) and the
// test database. Tokens are signed by the auth instance's own JWKS, as the token endpoint does;
// requests use the stateless JSON-RPC form (`tools/list`, `tools/call`).
import { beforeEach, describe, expect, test, vi } from "vitest";
import { createAgentsMcpHandler } from "@/lib/agents-mcp";
import { mcpResource } from "@/lib/agents-oauth";
import { createAuth, type Auth } from "@/lib/auth";
import { resolveAuthEnv } from "@/lib/auth-env";
import { ownerDateKey } from "@/lib/time";
import { AGENT_TOOLS } from "@/modules/agents/tools";
import { lifeAreas } from "@/modules/core/db/schema";
import { financeExpenses, financeRecurringPayments } from "@/modules/finance/db/schema";
import { projects } from "@/modules/projects/db/schema";
import { tasks } from "@/modules/tasks/db/schema";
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

let auth: Auth;
let handler: (request: Request) => Promise<Response>;

beforeEach(() => {
  auth = createAuth(testDb, resolveAuthEnv(ENV));
  handler = createAgentsMcpHandler({ auth, db: testDb, baseURL: BASE_URL });
});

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
  });

  test("a token without brahua:read: 403 insufficient_scope", async () => {
    const response = await rpc("tools/list", {}, await accessToken({ scope: "openid" }));
    expect(response.status).toBe(403);
    expect(response.headers.get("www-authenticate") ?? "").toContain("insufficient_scope");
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
    const [area] = await testDb
      .insert(lifeAreas)
      .values({ slug: "work", name: "Trabajo", icon: "briefcase", color: "work" })
      .returning();
    const [project] = await testDb
      .insert(projects)
      .values({ name: "brahua-os", lifeAreaId: area.id, status: "active" })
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
    const [area] = await testDb
      .insert(lifeAreas)
      .values({ slug: "work", name: "Trabajo", icon: "briefcase", color: "work" })
      .returning();
    const [project] = await testDb
      .insert(projects)
      .values({ name: "brahua-os", lifeAreaId: area.id })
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
    };
    const failed: string[] = [];
    for (const tool of AGENT_TOOLS) {
      const result = await callTool(tool.name, empty[tool.name] ?? {}, token);
      if (result.isError) failed.push(`${tool.name}: ${result.text}`);
    }
    expect(failed).toEqual([]);
  });

  test("no tool ever returns finance data (SPEC-agents «Límites»)", async () => {
    // A payment due today and an expense today, with values no other module could produce.
    const today = ownerDateKey(new Date());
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
    expect(JSON.stringify(await selectFinanceTodaySummary(testDb, new Date()))).toContain(
      payment.name,
    );
    const token = await accessToken();
    const args: Record<string, Record<string, unknown>> = {
      get_project: { id: "00000000-0000-4000-8000-000000000000" },
      search_notes: { query: "canario" },
      list_tasks: { includeDone: true },
    };
    const leaks: string[] = [];
    for (const tool of AGENT_TOOLS) {
      const { text } = await callTool(tool.name, args[tool.name] ?? {}, token);
      if (/CANARIO|987654|9876[.,]54/i.test(text)) leaks.push(tool.name);
    }
    expect(leaks).toEqual([]);
  });
});
