// Limits and vocabularies of `agents` (SPEC-agents v1.1 "Datos", "Propuesta", "Estado del agente").
// Plain constants, no server-only: the schema, the tools, the copy and tests share them.

/**
 * The agents that may sign a write. Every Claude Code agent shares one OAuth client, so this name
 * is self-declared: it says who did what on screen and never authorizes anything (SPEC v1.1).
 */
/** The owner's page of the agents: status strip, inbox and history (A5). */
export const AGENTS_PATH = "/agents";

export const AGENT_NAMES = ["lab", "music", "alimentacion"] as const;
export type AgentName = (typeof AGENT_NAMES)[number];

export const PROPOSAL_STATUSES = ["pending", "approved", "rejected", "withdrawn"] as const;
export type ProposalStatus = (typeof PROPOSAL_STATUSES)[number];

export const PROPOSAL_TITLE_MAX_LENGTH = 120;
export const PROPOSAL_BODY_MAX_LENGTH = 10_000;
export const PROPOSAL_OPTION_MAX_LENGTH = 200;
export const PROPOSAL_OPTIONS_MAX = 3;
export const PROPOSAL_RECOMMENDATION_MAX_LENGTH = 1_000;
export const PROPOSAL_IF_NOT_DONE_MAX_LENGTH = 1_000;
export const PROPOSAL_NOTE_MAX_LENGTH = 1_000;

/**
 * Proposals one OAuth client may leave per Lima day (decisión autónoma para revisar con el owner):
 * a loop must not flood the owner's inbox and notifications. Counted per client, the real identity.
 */
export const PROPOSALS_PER_DAY = 10;

export const AGENT_STATES = ["working", "waiting", "idle"] as const;
export type AgentState = (typeof AGENT_STATES)[number];
export const AGENT_ACTIVITY_MAX_LENGTH = 80;
/** Without news for this long, an agent reads as idle (computed on read, no cron). */
export const AGENT_IDLE_AFTER_MS = 30 * 60 * 1000;

/** The tools whose calls `agent_events` records (writes only). */
export const AGENT_EVENT_TOOLS = ["create_proposal", "withdraw_proposal", "set_status"] as const;
export type AgentEventTool = (typeof AGENT_EVENT_TOOLS)[number];

/**
 * How long the owner's «Deshacer» of a decision stays valid, from `decided_at` (like the bot's
 * captures; decisión autónoma para revisar con el owner): the agent may already have acted on it.
 */
export const DECISION_UNDO_WINDOW_MS = 24 * 60 * 60 * 1000;
