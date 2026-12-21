import { sql } from "drizzle-orm";
import { check, index, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import {
  AGENT_ACTIVITY_MAX_LENGTH,
  AGENT_EVENT_TOOLS,
  AGENT_NAMES,
  AGENT_STATES,
  PROPOSAL_BODY_MAX_LENGTH,
  PROPOSAL_IF_NOT_DONE_MAX_LENGTH,
  PROPOSAL_NOTE_MAX_LENGTH,
  PROPOSAL_OPTION_MAX_LENGTH,
  PROPOSAL_OPTIONS_MAX,
  PROPOSAL_RECOMMENDATION_MAX_LENGTH,
  PROPOSAL_STATUSES,
  PROPOSAL_TITLE_MAX_LENGTH,
} from "../agents-constants";

/** A compile-time number inside a CHECK (never user input). */
const n = (value: number) => sql.raw(String(value));
/** A compile-time list of words inside a CHECK (never user input). */
const words = (values: readonly string[]) => sql.raw(values.map((word) => `'${word}'`).join(", "));

// Defense in depth behind the tools' Zod schemas (SPEC-agents v1.1 "Datos"): raw SQL or a bug
// can't store an unknown agent, status or state, an empty or too long text or option, more than
// 3 options, or a decision date on a proposal nobody decided.
// `agent_client_id` is the OAuth client (the real identity); `agent` is the self-declared name,
// for display only.

/** A4: what an agent asks the owner to decide. Soft delete; approving runs nothing. */
export const agentProposals = pgTable(
  "agent_proposals",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    agentClientId: text("agent_client_id").notNull(),
    agent: text("agent", { enum: AGENT_NAMES }).notNull(),
    title: text("title").notNull(), // 1–120
    body: text("body").notNull(), // Markdown context, 1–10 000
    options: text("options")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`), // 0–3, each 1–200
    recommendation: text("recommendation").notNull(), // 1–1000
    ifNotDone: text("if_not_done"), // ≤ 1000, optional
    status: text("status", { enum: PROPOSAL_STATUSES }).notNull().default("pending"),
    ownerNote: text("owner_note"), // ≤ 1000, only once decided
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => sql`now()`),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (table) => [
    check("agent_proposals_agent_check", sql`${table.agent} in (${words(AGENT_NAMES)})`),
    check("agent_proposals_status_check", sql`${table.status} in (${words(PROPOSAL_STATUSES)})`),
    check(
      "agent_proposals_client_check",
      sql`char_length(${table.agentClientId}) between 1 and 2000`,
    ),
    check(
      "agent_proposals_title_check",
      sql`char_length(btrim(${table.title})) between 1 and ${n(PROPOSAL_TITLE_MAX_LENGTH)}`,
    ),
    check(
      "agent_proposals_body_check",
      sql`char_length(btrim(${table.body})) between 1 and ${n(PROPOSAL_BODY_MAX_LENGTH)}`,
    ),
    check(
      "agent_proposals_options_check",
      // At most 3, so each one is checked by position (a CHECK can't hold a subquery over the
      // array); a 1-based index past the end reads null.
      sql`coalesce(array_length(${table.options}, 1), 0) <= ${n(PROPOSAL_OPTIONS_MAX)}
        and array_position(${table.options}, null) is null
        and coalesce(char_length(btrim(${table.options}[1])) between 1 and ${n(PROPOSAL_OPTION_MAX_LENGTH)}, true)
        and coalesce(char_length(btrim(${table.options}[2])) between 1 and ${n(PROPOSAL_OPTION_MAX_LENGTH)}, true)
        and coalesce(char_length(btrim(${table.options}[3])) between 1 and ${n(PROPOSAL_OPTION_MAX_LENGTH)}, true)`,
    ),
    check(
      "agent_proposals_recommendation_check",
      sql`char_length(btrim(${table.recommendation})) between 1 and ${n(PROPOSAL_RECOMMENDATION_MAX_LENGTH)}`,
    ),
    check(
      "agent_proposals_if_not_done_check",
      sql`${table.ifNotDone} is null or char_length(btrim(${table.ifNotDone})) between 1 and ${n(PROPOSAL_IF_NOT_DONE_MAX_LENGTH)}`,
    ),
    check(
      "agent_proposals_note_check",
      sql`${table.ownerNote} is null or (
        ${table.status} in ('approved', 'rejected')
        and char_length(btrim(${table.ownerNote})) between 1 and ${n(PROPOSAL_NOTE_MAX_LENGTH)}
      )`,
    ),
    check(
      "agent_proposals_decided_check",
      sql`(${table.status} in ('approved', 'rejected')) = (${table.decidedAt} is not null)`,
    ),
    // The inbox (pending first, newest first) and one client's proposals and daily count.
    index("agent_proposals_status_idx")
      .on(table.status, table.createdAt)
      .where(sql`${table.deletedAt} is null`),
    index("agent_proposals_client_idx").on(table.agentClientId, table.createdAt),
  ],
);

/** A4: what each agent is doing, one row per agent name (the virtual office's base). */
export const agentStatus = pgTable(
  "agent_status",
  {
    agent: text("agent", { enum: AGENT_NAMES }).primaryKey(),
    agentClientId: text("agent_client_id").notNull(),
    state: text("state", { enum: AGENT_STATES }).notNull(),
    activity: text("activity"), // ≤ 80, optional
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check("agent_status_agent_check", sql`${table.agent} in (${words(AGENT_NAMES)})`),
    check("agent_status_state_check", sql`${table.state} in (${words(AGENT_STATES)})`),
    check("agent_status_client_check", sql`char_length(${table.agentClientId}) between 1 and 2000`),
    check(
      "agent_status_activity_check",
      sql`${table.activity} is null or char_length(btrim(${table.activity})) between 1 and ${n(AGENT_ACTIVITY_MAX_LENGTH)}`,
    ),
  ],
);

/** A4: one row per write through the MCP (never arguments, never tokens). */
export const agentEvents = pgTable(
  "agent_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    agentClientId: text("agent_client_id").notNull(),
    agent: text("agent", { enum: AGENT_NAMES }).notNull(),
    tool: text("tool", { enum: AGENT_EVENT_TOOLS }).notNull(),
    objectId: uuid("object_id"), // the proposal, when there is one
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check("agent_events_agent_check", sql`${table.agent} in (${words(AGENT_NAMES)})`),
    check("agent_events_tool_check", sql`${table.tool} in (${words(AGENT_EVENT_TOOLS)})`),
    check("agent_events_client_check", sql`char_length(${table.agentClientId}) between 1 and 2000`),
    index("agent_events_created_idx").on(table.createdAt),
  ],
);
