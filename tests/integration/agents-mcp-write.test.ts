// SPEC-agents v1.1, A4: the agents' own writes through the real MCP endpoint (proposals, status,
// audit events) over the real Better Auth and the test database. Same harness as
// agents-mcp-read.test.ts: tokens signed by the auth instance's JWKS, stateless JSON-RPC calls.
import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { createAgentsMcpHandler } from "@/lib/agents-mcp";
import { mcpResource } from "@/lib/agents-oauth";
import { createAuth, type Auth } from "@/lib/auth";
import { resolveAuthEnv } from "@/lib/auth-env";
import { PROPOSALS_PER_DAY } from "@/modules/agents/agents-constants";
import { agentEvents, agentProposals, agentStatus } from "@/modules/agents/db/schema";
import { PROPOSAL_QUOTA_MESSAGE } from "@/modules/agents/mcp/create-proposal";
import { NOT_WITHDRAWABLE_MESSAGE } from "@/modules/agents/mcp/withdraw-proposal";
import { missingScopeMessage } from "@/modules/agents/server";
import { grantConsent } from "./agent-consent";
import { testDb } from "./test-db";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/db")>()),
  getDb: () => testDb,
}));

const BASE_URL = "http://localhost:3417";
const RESOURCE = mcpResource(BASE_URL);
const CLAUDE_CODE = "https://claude.example/oauth/claude-code-client-metadata";
const OTHER_CLIENT = "https://other.example/client.json";
const ALL_SCOPES = "openid brahua:read brahua:proposals.write brahua:status.write";
const ENV = {
  BETTER_AUTH_SECRET: "test-secret-that-is-at-least-32-characters-long",
  BETTER_AUTH_URL: BASE_URL,
  OWNER_EMAIL: "owner@example.com",
  NODE_ENV: "test",
};

/** The tools' clock: Wednesday 16 December 2026, 10:00 in Lima (tokens use the real time). */
let now = new Date("2026-12-16T15:00:00Z");

let auth: Auth;
let handler: (request: Request) => Promise<Response>;

beforeEach(async () => {
  await grantConsent(testDb, CLAUDE_CODE);
  await grantConsent(testDb, OTHER_CLIENT);
  now = new Date("2026-12-16T15:00:00Z");
  auth = createAuth(testDb, resolveAuthEnv(ENV));
  handler = createAgentsMcpHandler({ auth, db: testDb, baseURL: BASE_URL, now: () => now });
});

async function accessToken(claims: Record<string, unknown> = {}): Promise<string> {
  const { baseURL: issuer } = await auth.$context;
  const iat = Math.floor(Date.now() / 1000);
  const { token } = (await auth.api.signJWT({
    body: {
      payload: {
        iss: issuer,
        aud: RESOURCE,
        sub: "owner-id",
        azp: CLAUDE_CODE,
        scope: ALL_SCOPES,
        iat,
        exp: iat + 600,
        ...claims,
      },
    },
  })) as { token: string };
  return token;
}

let rpcId = 0;
async function callTool(name: string, args: Record<string, unknown>, token: string) {
  const response = await handler(
    new Request(`${BASE_URL}/api/mcp`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: ++rpcId,
        method: "tools/call",
        params: { name, arguments: args },
      }),
    }),
  );
  expect(response.status).toBe(200);
  const text = await response.text();
  const data = text.includes("data:")
    ? text
        .split("\n")
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice(5))
        .join("")
    : text;
  const { result } = JSON.parse(data) as {
    result?: { content?: { text: string }[]; isError?: boolean };
  };
  const body = result?.content?.[0]?.text ?? "";
  return { isError: result?.isError ?? false, text: body, json: () => JSON.parse(body || "null") };
}

const proposal = (overrides: Record<string, unknown> = {}) => ({
  agent: "lab",
  title: "Pausar pet-care",
  body: "Se solapa con **Paw Tracker**.\n\n- Mismo público\n- Menos tiempo",
  options: ["Pausar", "Fusionar con Paw Tracker"],
  recommendation: "Pausar hasta enero.",
  ...overrides,
});

describe("create_proposal (A4)", () => {
  test("leaves a pending proposal signed by the token's client and the agent, with its event", async () => {
    const token = await accessToken();
    const created = await callTool("create_proposal", proposal(), token);

    expect(created.isError).toBe(false);
    const { id, status } = created.json();
    expect(status).toBe("pending");
    const [row] = await testDb.select().from(agentProposals).where(eq(agentProposals.id, id));
    expect(row).toMatchObject({
      agentClientId: CLAUDE_CODE,
      agent: "lab",
      title: "Pausar pet-care",
      options: ["Pausar", "Fusionar con Paw Tracker"],
      ifNotDone: null,
      status: "pending",
      decidedAt: null,
    });
    expect(row.body).toContain("\n- Mismo público");
    const events = await testDb.select().from(agentEvents);
    expect(events).toEqual([
      expect.objectContaining({
        agentClientId: CLAUDE_CODE,
        agent: "lab",
        tool: "create_proposal",
        objectId: id,
      }),
    ]);
  });

  test("refuses invalid input before writing anything", async () => {
    const token = await accessToken();
    for (const bad of [
      proposal({ agent: "finance" }),
      proposal({ title: "  " }),
      proposal({ options: ["a", "b", "c", "d"] }),
      proposal({ body: "con \u0000 nulo" }),
    ]) {
      expect((await callTool("create_proposal", bad, token)).isError, JSON.stringify(bad)).toBe(
        true,
      );
    }
    expect(await testDb.select().from(agentProposals)).toEqual([]);
    expect(await testDb.select().from(agentEvents)).toEqual([]);
  });

  test("needs brahua:proposals.write", async () => {
    const result = await callTool(
      "create_proposal",
      proposal(),
      await accessToken({ scope: "openid brahua:read" }),
    );
    expect(result).toMatchObject({
      isError: true,
      text: missingScopeMessage("brahua:proposals.write"),
    });
    expect(await testDb.select().from(agentProposals)).toEqual([]);
  });

  test("the daily cap holds under concurrent calls, per client and Lima day", async () => {
    const token = await accessToken();
    // Twice the cap at once: exactly the cap passes, the rest read the quota message.
    const results = await Promise.all(
      Array.from({ length: PROPOSALS_PER_DAY * 2 }, (_, i) =>
        callTool("create_proposal", proposal({ title: `Idea ${i}` }), token),
      ),
    );
    expect(results.filter((result) => !result.isError)).toHaveLength(PROPOSALS_PER_DAY);
    for (const refused of results.filter((result) => result.isError)) {
      expect(refused.text).toBe(PROPOSAL_QUOTA_MESSAGE);
    }
    // A refused call leaves nothing behind, not even its event.
    expect(await testDb.select().from(agentEvents)).toHaveLength(PROPOSALS_PER_DAY);
    // 23:59:59 in Lima is still the same day.
    now = new Date("2026-12-17T04:59:59Z");
    expect((await callTool("create_proposal", proposal(), token)).text).toBe(
      PROPOSAL_QUOTA_MESSAGE,
    );

    // Positive controls: another client still can today, and this one can again tomorrow
    // (00:00 in Lima is 05:00 UTC).
    const other = await callTool(
      "create_proposal",
      proposal(),
      await accessToken({ azp: OTHER_CLIENT }),
    );
    expect(other.isError).toBe(false);
    now = new Date("2026-12-17T05:00:00Z");
    expect((await callTool("create_proposal", proposal(), token)).isError).toBe(false);
  });
});

describe("withdraw_proposal and list_my_proposals (A4)", () => {
  test("an agent withdraws only its own pending proposals and reads only its own", async () => {
    const token = await accessToken();
    const lab = (await callTool("create_proposal", proposal(), token)).json().id;
    const music = (
      await callTool("create_proposal", proposal({ agent: "music", title: "Set de enero" }), token)
    ).json().id;
    const elsewhere = (
      await callTool("create_proposal", proposal(), await accessToken({ azp: OTHER_CLIENT }))
    ).json().id;

    // Another agent's, or another client's: refused, untouched.
    for (const id of [music, elsewhere]) {
      const refused = await callTool("withdraw_proposal", { agent: "lab", id }, token);
      expect(refused).toMatchObject({ isError: true, text: NOT_WITHDRAWABLE_MESSAGE });
    }
    // Its own: withdrawn once; a second time it is no longer pending.
    expect((await callTool("withdraw_proposal", { agent: "lab", id: lab }, token)).json()).toEqual({
      id: lab,
      status: "withdrawn",
    });
    expect(await callTool("withdraw_proposal", { agent: "lab", id: lab }, token)).toMatchObject({
      isError: true,
      text: NOT_WITHDRAWABLE_MESSAGE,
    });

    const mine = (await callTool("list_my_proposals", { agent: "lab" }, token)).json();
    expect(
      mine.proposals.map((row: { id: string; status: string }) => [row.id, row.status]),
    ).toEqual([[lab, "withdrawn"]]);
    const statuses = await testDb
      .select({ id: agentProposals.id, status: agentProposals.status })
      .from(agentProposals);
    expect(new Map(statuses.map((row) => [row.id, row.status]))).toEqual(
      new Map([
        [lab, "withdrawn"],
        [music, "pending"],
        [elsewhere, "pending"],
      ]),
    );
    const withdrawals = await testDb
      .select()
      .from(agentEvents)
      .where(eq(agentEvents.tool, "withdraw_proposal"));
    expect(withdrawals.map((event) => event.objectId)).toEqual([lab]);
  });

  test("the owner's answer comes back to the agent; deleted proposals never do", async () => {
    const token = await accessToken();
    const approved = (await callTool("create_proposal", proposal(), token)).json().id;
    const deleted = (await callTool("create_proposal", proposal({ title: "Otra" }), token)).json()
      .id;
    // What A5's «Aprobar» will write; here straight in the database.
    await testDb
      .update(agentProposals)
      .set({ status: "approved", ownerNote: "Sí, hasta enero.", decidedAt: now })
      .where(eq(agentProposals.id, approved));
    await testDb
      .update(agentProposals)
      .set({ deletedAt: now })
      .where(eq(agentProposals.id, deleted));

    const { proposals } = (
      await callTool("list_my_proposals", { agent: "lab", status: "approved" }, token)
    ).json();
    expect(proposals).toEqual([
      expect.objectContaining({
        id: approved,
        status: "approved",
        ownerNote: "Sí, hasta enero.",
        decidedAt: now.toISOString(),
      }),
    ]);
    const all = (await callTool("list_my_proposals", { agent: "lab" }, token)).json();
    expect(all.proposals.map((row: { id: string }) => row.id)).toEqual([approved]);
  });
});

describe("set_status (A4)", () => {
  test("one row per agent, last call wins; only a change is an event", async () => {
    const token = await accessToken();
    const working = { agent: "lab", state: "working", activity: "revisión  semanal" };
    await callTool("set_status", working, token);
    // The same report again (a loop): it only moves last_seen_at.
    now = new Date("2026-12-16T15:05:00Z");
    await callTool("set_status", { ...working, activity: "revisión semanal" }, token);
    expect(await testDb.select().from(agentStatus)).toEqual([
      expect.objectContaining({ state: "working", activity: "revisión semanal", lastSeenAt: now }),
    ]);
    expect(await testDb.select().from(agentEvents)).toHaveLength(1);
    now = new Date("2026-12-16T15:10:00Z");
    const last = await callTool("set_status", { agent: "lab", state: "waiting" }, token);
    expect(last.json()).toEqual({ agent: "lab", state: "waiting", activity: null });

    expect(await testDb.select().from(agentStatus)).toEqual([
      {
        agent: "lab",
        agentClientId: CLAUDE_CODE,
        state: "waiting",
        activity: null,
        lastSeenAt: now,
      },
    ]);
    const events = await testDb.select().from(agentEvents);
    expect(events.map((event) => [event.tool, event.objectId])).toEqual([
      ["set_status", null],
      ["set_status", null],
    ]);
  });

  test("needs brahua:status.write; the activity line is bounded", async () => {
    const readOnly = await accessToken({ scope: "openid brahua:read" });
    expect((await callTool("set_status", { agent: "lab", state: "working" }, readOnly)).text).toBe(
      missingScopeMessage("brahua:status.write"),
    );
    const token = await accessToken();
    expect(
      (
        await callTool(
          "set_status",
          { agent: "lab", state: "working", activity: "x".repeat(81) },
          token,
        )
      ).isError,
    ).toBe(true);
    expect(await testDb.select().from(agentStatus)).toEqual([]);
  });
});

describe("agents tables refuse what the tools would never write (CHECKs)", () => {
  const proposalRow = (values: string) =>
    testDb.execute(
      sql.raw(
        `insert into agent_proposals (agent_client_id, agent, title, body, recommendation, if_not_done, options, status, decided_at, owner_note) values ${values}`,
      ),
    );
  const ok = `('c', 'lab', 't', 'b', 'r', null, '{uno}', 'pending', null, null)`;

  test("agent_proposals: each rule, named, with a row that passes as positive control", async () => {
    await expect(proposalRow(ok)).resolves.toBeDefined();
    await expect(
      proposalRow(`('c', 'lab', 't', 'b', 'r', 'n', '{}', 'approved', now(), 'ok')`),
    ).resolves.toBeDefined();
    const long = (n: number) => "x".repeat(n);
    const cases: [string, string][] = [
      [
        "agent_proposals_agent_check",
        `('c', 'jarvis', 't', 'b', 'r', null, '{}', 'pending', null, null)`,
      ],
      [
        "agent_proposals_status_check",
        `('c', 'lab', 't', 'b', 'r', null, '{}', 'done', null, null)`,
      ],
      [
        "agent_proposals_client_check",
        `('', 'lab', 't', 'b', 'r', null, '{}', 'pending', null, null)`,
      ],
      [
        "agent_proposals_title_check",
        `('c', 'lab', ' ', 'b', 'r', null, '{}', 'pending', null, null)`,
      ],
      [
        "agent_proposals_title_check",
        `('c', 'lab', '${long(121)}', 'b', 'r', null, '{}', 'pending', null, null)`,
      ],
      [
        "agent_proposals_body_check",
        `('c', 'lab', 't', ' ', 'r', null, '{}', 'pending', null, null)`,
      ],
      [
        "agent_proposals_recommendation_check",
        `('c', 'lab', 't', 'b', ' ', null, '{}', 'pending', null, null)`,
      ],
      [
        "agent_proposals_if_not_done_check",
        `('c', 'lab', 't', 'b', 'r', ' ', '{}', 'pending', null, null)`,
      ],
      [
        "agent_proposals_options_check",
        `('c', 'lab', 't', 'b', 'r', null, '{a,b,c,d}', 'pending', null, null)`,
      ],
      [
        "agent_proposals_options_check",
        `('c', 'lab', 't', 'b', 'r', null, '{a,NULL}', 'pending', null, null)`,
      ],
      [
        "agent_proposals_options_check",
        `('c', 'lab', 't', 'b', 'r', null, '{a,"  "}', 'pending', null, null)`,
      ],
      [
        "agent_proposals_options_check",
        `('c', 'lab', 't', 'b', 'r', null, '{a,b,${long(201)}}', 'pending', null, null)`,
      ],
      [
        "agent_proposals_decided_check",
        `('c', 'lab', 't', 'b', 'r', null, '{}', 'approved', null, null)`,
      ],
      [
        "agent_proposals_decided_check",
        `('c', 'lab', 't', 'b', 'r', null, '{}', 'pending', now(), null)`,
      ],
      [
        "agent_proposals_note_check",
        `('c', 'lab', 't', 'b', 'r', null, '{}', 'pending', null, 'nota')`,
      ],
    ];
    for (const [constraint, values] of cases) {
      await expect(proposalRow(values), values).rejects.toMatchObject({
        cause: { code: "23514", constraint },
      });
    }
  });

  test("agent_status and agent_events: each rule, named, with positive controls", async () => {
    const status = (values: string) =>
      testDb.execute(
        sql.raw(
          `insert into agent_status (agent, agent_client_id, state, activity) values ${values}`,
        ),
      );
    const event = (values: string) =>
      testDb.execute(
        sql.raw(`insert into agent_events (agent, agent_client_id, tool) values ${values}`),
      );
    await expect(status(`('lab', 'c', 'working', 'algo')`)).resolves.toBeDefined();
    await expect(event(`('lab', 'c', 'set_status')`)).resolves.toBeDefined();
    const cases: [string, () => Promise<unknown>][] = [
      ["agent_status_agent_check", () => status(`('jarvis', 'c', 'working', null)`)],
      ["agent_status_state_check", () => status(`('music', 'c', 'sleeping', null)`)],
      ["agent_status_client_check", () => status(`('music', '', 'working', null)`)],
      ["agent_status_activity_check", () => status(`('music', 'c', 'working', ' ')`)],
      [
        "agent_status_activity_check",
        () => status(`('music', 'c', 'working', '${"x".repeat(81)}')`),
      ],
      ["agent_events_agent_check", () => event(`('jarvis', 'c', 'set_status')`)],
      ["agent_events_tool_check", () => event(`('lab', 'c', 'create_task')`)],
      ["agent_events_client_check", () => event(`('lab', '', 'set_status')`)],
    ];
    for (const [constraint, insert] of cases) {
      await expect(insert(), constraint).rejects.toMatchObject({
        cause: { code: "23514", constraint },
      });
    }
  });
});
