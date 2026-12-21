// The agents' MCP server for one request (SPEC-agents, A3). Each tool checks its own scope (the
// route already required `brahua:read`), runs, and answers compact JSON. A failure is logged with
// the tool's name and the error's name and code only (never arguments, results or the token) and
// answered with a generic message.
import { McpServer } from "@modelcontextprotocol/server";
import { describeError } from "@/lib/describe-error";
import { AgentToolError, type AgentContext, type AgentTool } from "./define-agent-tool";
import { READ_SCOPE } from "./scopes";

export const AGENT_SERVER_INFO = { name: "brahua-os", version: "1.0.0" };

export const TOOL_FAILED_MESSAGE = "No se pudo completar. Vuelve a intentarlo.";
export const missingScopeMessage = (scope: string) =>
  `Este agente no tiene el permiso ${scope}: pídelo al conectarlo de nuevo.`;

type ToolResult = { content: { type: "text"; text: string }[]; isError?: boolean };

/** Runs one tool for the agent of `context`: scope first, then the tool, as text JSON. */
export async function runAgentTool(
  tool: AgentTool,
  input: unknown,
  context: AgentContext,
): Promise<ToolResult> {
  if (!context.scopes.has(tool.scope)) {
    return { isError: true, content: [{ type: "text", text: missingScopeMessage(tool.scope) }] };
  }
  try {
    const result = await tool.run(input as never, context);
    return { content: [{ type: "text", text: JSON.stringify(result) }] };
  } catch (error) {
    if (error instanceof AgentToolError) {
      return { isError: true, content: [{ type: "text", text: error.message }] };
    }
    console.error(
      JSON.stringify({
        level: "error",
        event: "agent_tool_failed",
        tool: tool.name,
        ...describeError(error),
      }),
    );
    return { isError: true, content: [{ type: "text", text: TOOL_FAILED_MESSAGE }] };
  }
}

/** A server with `tools` for the agent of `context`. */
export function buildAgentServer(tools: readonly AgentTool[], context: AgentContext): McpServer {
  const server = new McpServer(AGENT_SERVER_INFO, { capabilities: { tools: {} } });
  for (const tool of tools) {
    server.registerTool(
      tool.name,
      {
        title: tool.title,
        description: tool.description,
        inputSchema: tool.input,
        annotations: { readOnlyHint: tool.scope === READ_SCOPE, openWorldHint: false },
      },
      (input: unknown) => runAgentTool(tool, input, context),
    );
  }
  return server;
}
