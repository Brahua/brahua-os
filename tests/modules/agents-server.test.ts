// @vitest-environment node
import { afterEach, describe, expect, test, vi } from "vitest";
import { z } from "zod";
import { agentFromClaims } from "@/lib/agents-mcp";
import { defineAgentTool, type AgentContext } from "@/modules/agents/define-agent-tool";
import { missingScopeMessage, runAgentTool, TOOL_FAILED_MESSAGE } from "@/modules/agents/server";

vi.mock("server-only", () => ({}));

const context = (scopes: string[]): AgentContext => ({
  db: {} as AgentContext["db"],
  clientId: "https://agents.example/lab.json",
  scopes: new Set(scopes),
  now: new Date("2026-12-20T15:00:00Z"),
});

const echo = defineAgentTool({
  name: "echo",
  title: "Echo",
  description: "test",
  scope: "brahua:read",
  input: z.object({ text: z.string() }),
  run: async ({ text }, { clientId }) => ({ text, clientId }),
});

afterEach(() => vi.restoreAllMocks());

describe("runAgentTool", () => {
  test("answers the tool's result as compact JSON, with the agent from the token", async () => {
    expect(await runAgentTool(echo, { text: "hola" }, context(["brahua:read"]))).toEqual({
      content: [
        { type: "text", text: '{"text":"hola","clientId":"https://agents.example/lab.json"}' },
      ],
    });
  });

  test("a token without the tool's scope never runs it", async () => {
    const run = vi.fn();
    const tool = { ...echo, scope: "brahua:proposals.write" as const, run };
    const result = await runAgentTool(tool, { text: "x" }, context(["brahua:read"]));
    expect(result).toEqual({
      isError: true,
      content: [{ type: "text", text: missingScopeMessage("brahua:proposals.write") }],
    });
    expect(run).not.toHaveBeenCalled();
  });

  test("a failure is a generic tool error; the log names the tool, never arguments or message", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const failing = defineAgentTool({
      ...echo,
      run: async () => {
        throw new Error("select … where note = 'SECRETO'");
      },
    });

    const result = await runAgentTool(failing, { text: "SECRETO" }, context(["brahua:read"]));

    expect(result).toEqual({
      isError: true,
      content: [{ type: "text", text: TOOL_FAILED_MESSAGE }],
    });
    const logged = log.mock.calls.flat().join(" ");
    expect(logged).toContain('"tool":"echo"');
    expect(logged).not.toContain("SECRETO");
  });
});

describe("agentFromClaims", () => {
  test("the agent is the token's azp (or client_id); only known agent scopes count", () => {
    expect(
      agentFromClaims({ azp: "https://a/lab.json", sub: "owner-1", scope: "openid brahua:read" }),
    ).toEqual({
      clientId: "https://a/lab.json",
      userId: "owner-1",
      scopes: new Set(["brahua:read"]),
    });
    expect(agentFromClaims({ client_id: "https://a/music.json" }).clientId).toBe(
      "https://a/music.json",
    );
  });

  test("a retired scope (brahua:tasks.create, A4) never counts, even if a refresh keeps it", () => {
    expect(
      agentFromClaims({ azp: "https://a/lab.json", scope: "brahua:tasks.create brahua:read" })
        .scopes,
    ).toEqual(new Set(["brahua:read"]));
  });

  test("odd claims read as no agent and no scopes", () => {
    expect(agentFromClaims({ azp: 42, sub: 7, scope: ["brahua:read"] })).toEqual({
      clientId: "",
      userId: "",
      scopes: new Set(),
    });
  });
});

describe("AgentToolError", () => {
  test("its own message reaches the agent, unlogged; any other error stays generic", async () => {
    const { AgentToolError } = await import("@/modules/agents/define-agent-tool");
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const refusing = defineAgentTool({
      ...echo,
      run: async () => {
        throw new AgentToolError("Ya dejaste 10 propuestas hoy.");
      },
    });
    expect(await runAgentTool(refusing, { text: "x" }, context(["brahua:read"]))).toEqual({
      isError: true,
      content: [{ type: "text", text: "Ya dejaste 10 propuestas hoy." }],
    });
    expect(log).not.toHaveBeenCalled();
  });
});
