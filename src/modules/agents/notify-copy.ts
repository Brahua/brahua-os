// Spanish copy of what `agents` says outside its own page (SPEC-agents v1.1 "Avisos" and "Hoy"):
// the reminder of a new proposal and the card on Hoy. Client-safe, no server code. The /agents
// page's copy lives in agents-copy.ts.
import type { AgentName } from "./agents-constants";
import { AGENT_LABELS } from "./agents-copy";

// One map of names for the whole module (the /agents page owns it).
export { AGENT_LABELS } from "./agents-copy";

/**
 * «Lab dejó una propuesta: Pausar pet-care». The title is the agent's (≤ 120, control and format
 * characters already rejected when it was written); it goes on one line. No amounts, no body.
 */
export function proposalReminderText(agent: AgentName, title: string): string {
  const oneLine = title.replace(/\s+/g, " ").trim();
  return `${AGENT_LABELS[agent]} dejó una propuesta: ${oneLine}`;
}

/** The card on Hoy: only rendered when at least one proposal waits. */
export const PENDING_CARD_COPY = {
  title: (count: number) =>
    count === 1 ? "1 propuesta esperando" : `${count} propuestas esperando`,
  text: "Tus agentes esperan que decidas. Aprobar no ejecuta nada: ellos leen tu respuesta.",
  action: (count: number) => (count === 1 ? "Ver la propuesta" : `Ver las ${count} propuestas`),
} as const;
