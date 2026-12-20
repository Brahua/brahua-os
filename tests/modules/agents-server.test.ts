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
    const tool = { ...echo, scope: "brahua:tasks.create" as const, run };
    const result = await runAgentTool(tool, { text: "x" }, context(["brahua:read"]));
    expect(result).toEqual({
      isError: true,
      content: [{ type: "text", text: missingScopeMessage("brahua:tasks.create") }],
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
  test("the agent is the token's azp (or client_id); scopes split by spaces", () => {
    expect(agentFromClaims({ azp: "https://a/lab.json", scope: "openid brahua:read" })).toEqual({
      clientId: "https://a/lab.json",
      scopes: new Set(["openid", "brahua:read"]),
    });
    expect(agentFromClaims({ client_id: "https://a/music.json" }).clientId).toBe(
      "https://a/music.json",
    );
  });

  test("odd claims read as no agent and no scopes", () => {
    expect(agentFromClaims({ azp: 42, scope: ["brahua:read"] })).toEqual({
      clientId: "",
      scopes: new Set(),
    });
  });
});
