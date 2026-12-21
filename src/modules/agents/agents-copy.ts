// Spanish copy of the `agents` module (SPEC-agents). UI text only; no server code.
import type { AgentScope } from "@/lib/agents-oauth";
import { OWNER_TIME_ZONE } from "@/lib/time";
import type { AgentName, AgentState, ProposalStatus } from "./agents-constants";

const SCOPE_LABELS: Record<AgentScope, string> = {
  "brahua:read":
    "Leer tus proyectos, tareas, metas, aprendizaje, notas, hábitos, salud y hogar (finanzas no).",
  "brahua:proposals.write": "Dejarte propuestas para que las apruebes o rechaces.",
  "brahua:status.write": "Contar qué está haciendo.",
};

const OFFLINE_ACCESS_LABEL =
  "Seguir conectado sin pedirte que entres cada hora (hasta que lo revoques).";

/** Scopes that only identify the session; they say nothing about the owner's data. */
const IDENTITY_SCOPES = new Set(["openid", "profile", "email"]);

export function scopeLabel(scope: AgentScope): string {
  return SCOPE_LABELS[scope];
}

function isAgentScope(scope: string): scope is AgentScope {
  return Object.hasOwn(SCOPE_LABELS, scope);
}

/** One line per requested scope, in the order asked. Unknown scopes stay visible, never hidden. */
export function consentScopeLines(scopes: readonly string[]): string[] {
  const lines: string[] = [];
  for (const scope of scopes) {
    if (IDENTITY_SCOPES.has(scope)) continue;
    if (scope === "offline_access") lines.push(OFFLINE_ACCESS_LABEL);
    else if (isAgentScope(scope)) lines.push(scopeLabel(scope));
    else lines.push(`Permiso desconocido: ${scope}`);
  }
  return lines;
}

export const CONSENT_COPY = {
  title: "Conectar un agente",
  intro: (agent: string) => `${agent} quiere acceder a brahua-os para:`,
  allow: "Permitir",
  allowing: "Conectando…",
  cancelling: "Cancelando…",
  cancel: "Cancelar",
  failed: "No se pudo completar la conexión. Vuelve a intentarlo desde el agente.",
  invalid: "Este enlace de conexión no es válido o caducó. Vuelve a intentarlo desde el agente.",
  unknownAgent: "Un agente",
};

export const AGENTS_SETTINGS_COPY = {
  title: "Agentes",
  link: "Agentes conectados",
  linkSubtitle: "Qué agentes de IA entran a tus datos",
  intro:
    "Los agentes de IA que conectaste desde Claude Code. Revocar corta su acceso: tendrán que volver a pedirte permiso.",
  empty: "Ningún agente conectado todavía.",
  connectedOn: (date: string) => `Conectado el ${date}`,
  revoke: "Revocar acceso",
  revoking: "Revocando…",
  revoked: (agent: string) => `Acceso de ${agent} revocado.`,
  revokeFailed: "No se pudo revocar el acceso. Vuelve a intentarlo.",
};

/**
 * How the page names each agent. The name is self-declared by the agent (SPEC-agents v1.1
 * "Identidad del agente"): the page says so and never trusts it for anything else.
 */
export const AGENT_LABELS: Record<AgentName, string> = {
  lab: "Lab",
  music: "Music",
  alimentacion: "Alimentación",
};

const STATE_LABELS: Record<AgentState, string> = {
  working: "Trabajando",
  waiting: "Esperando",
  idle: "Libre",
};

const STATUS_LABELS: Record<Exclude<ProposalStatus, "pending">, string> = {
  approved: "Aprobada",
  rejected: "Rechazada",
  withdrawn: "Retirada",
};

export const AGENTS_PAGE_COPY = {
  title: "Agentes",
  metaTitle: "Agentes · brahua-os",
  intro:
    "Lo que hacen tus agentes y lo que te proponen. Aprobar no ejecuta nada: el agente lee tu respuesta en su siguiente sesión.",
  stripLabel: "Estado de los agentes",
  stateLabel: (state: AgentState) => STATE_LABELS[state],
  /** The strip entry's accessible text: name, state and what it does. */
  stripEntry: (agent: AgentName, state: AgentState, activity: string | null) =>
    `${AGENT_LABELS[agent]}: ${STATE_LABELS[state]}${activity ? `, ${activity}` : ""}`,
  noActivity: "Sin novedades",
  inbox: "Bandeja",
  inboxEmpty: "Ninguna propuesta esperando. Cuando un agente te deje una, aparecerá aquí.",
  history: "Historial",
  historyEmpty: "Todavía no decidiste ninguna propuesta.",
  statusLabel: (status: Exclude<ProposalStatus, "pending">) => STATUS_LABELS[status],
  /** Under the title of a row and of the sheet: who signs it (self-declared) and when. */
  signedBy: (agent: AgentName, date: string) => `Firma: ${AGENT_LABELS[agent]} · ${date}`,
  selfDeclared:
    "El nombre del agente lo declara el propio agente: sirve para saber quién la dejó, no garantiza nada.",
  context: "Contexto",
  options: "Opciones",
  recommendation: "Recomendación",
  ifNotDone: "Si no se hace",
  note: "Nota para el agente (opcional)",
  noteHelp: (max: number) => `Hasta ${max} caracteres. El agente la lee junto con tu decisión.`,
  noteTooLong: (max: number) => `La nota no puede pasar de ${max} caracteres.`,
  ownerNote: "Tu nota",
  approve: "Aprobar",
  approving: "Aprobando…",
  reject: "Rechazar",
  rejecting: "Rechazando…",
  decidedTitle: (decision: "approved" | "rejected") =>
    decision === "approved" ? "Aprobada" : "Rechazada",
  decidedText: (title: string) => title,
  undo: "Deshacer",
  undone: "Decisión deshecha: la propuesta vuelve a la bandeja.",
  notPending: "Esta propuesta ya no está esperando: el agente la retiró o ya la decidiste.",
  undoExpired: "Ya no se puede deshacer: pasaron más de 24 horas desde la decisión.",
  changedMeanwhile: "No se deshizo: la propuesta cambió mientras tanto.",
  undoFailed: "No se pudo deshacer. Inténtalo de nuevo.",
  noticesLabel: "Avisos de agentes",
  actionHint: "Para deshacer, usa el botón Deshacer del aviso.",
};

const PROPOSAL_DATE = new Intl.DateTimeFormat("es-PE", {
  timeZone: OWNER_TIME_ZONE,
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

/** «16 dic, 10:00» in Lima, the same on the server and in the browser. */
export function formatProposalDate(iso: string): string {
  return PROPOSAL_DATE.format(new Date(iso));
}
