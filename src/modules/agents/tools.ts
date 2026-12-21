// Every tool of the agents' MCP server (SPEC-agents "Herramientas MCP"). A3: the reads; A4:
// the agents' own proposals and status (no tasks: brand work lives in Linear, SPEC v1.1). A test walks this list against finance (no tool reads it).
import type { AgentTool } from "./define-agent-tool";
import { createProposalTool } from "./mcp/create-proposal";
import { getHealthSummaryTool } from "./mcp/get-health-summary";
import { getProjectTool } from "./mcp/get-project";
import { getTodayTool } from "./mcp/get-today";
import { listGoalsTool } from "./mcp/list-goals";
import { listHabitsTool } from "./mcp/list-habits";
import { listHouseholdTool } from "./mcp/list-household";
import { listLearningTool } from "./mcp/list-learning";
import { listMyProposalsTool } from "./mcp/list-my-proposals";
import { listProjectsTool } from "./mcp/list-projects";
import { listTasksTool } from "./mcp/list-tasks";
import { searchNotesTool } from "./mcp/search-notes";
import { setStatusTool } from "./mcp/set-status";
import { withdrawProposalTool } from "./mcp/withdraw-proposal";

export const AGENT_TOOLS: readonly AgentTool[] = [
  getTodayTool,
  listProjectsTool,
  getProjectTool,
  listTasksTool,
  listGoalsTool,
  listLearningTool,
  searchNotesTool,
  listHabitsTool,
  getHealthSummaryTool,
  listHouseholdTool,
  listMyProposalsTool,
  createProposalTool,
  withdrawProposalTool,
  setStatusTool,
] as readonly AgentTool[];
