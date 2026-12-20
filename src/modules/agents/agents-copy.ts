// Spanish copy of the `agents` module (SPEC-agents). UI text only; no server code.
import type { AgentScope } from "@/lib/agents-oauth";

const SCOPE_LABELS: Record<AgentScope, string> = {
  "brahua:read":
    "Leer tus proyectos, tareas, metas, aprendizaje, notas, hábitos, salud y hogar (finanzas no).",
  "brahua:tasks.create": "Crear tareas en tu bandeja de entrada.",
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
