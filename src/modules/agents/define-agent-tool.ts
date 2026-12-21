// One MCP tool of the agents' server (SPEC-agents "Herramientas MCP"): a name, the scope it needs,
// its input as a Zod object (validated by the SDK before `run`) and what it does. `run` gets the
// database and the agent: tools never read the request or the token themselves.
import type { z } from "zod";
import type { Database } from "@/lib/db";
import type { AgentScope } from "./scopes";

export type AgentContext = {
  db: Database;
  /** The agent's OAuth client_id (its CIMD URL). */
  clientId: string;
  /** The scopes its token carries. */
  scopes: ReadonlySet<string>;
  now: Date;
};

export type AgentTool<Input extends z.ZodObject = z.ZodObject> = {
  name: string;
  title: string;
  /** What the agent reads to decide when to call it (English, like the protocol). */
  description: string;
  scope: AgentScope;
  input: Input;
  /** A JSON-safe result; never finance data, never secrets. */
  run: (input: z.output<Input>, context: AgentContext) => Promise<unknown>;
};

export function defineAgentTool<Input extends z.ZodObject>(
  tool: AgentTool<Input>,
): AgentTool<Input> {
  return tool;
}

/**
 * A refusal the agent should read (the daily cap, a proposal that is not its own). Its message is
 * written by us, never built from input or from a database error, so it is safe to return.
 */
export class AgentToolError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AgentToolError";
  }
}
