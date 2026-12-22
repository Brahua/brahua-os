# Plan: agents

> **Cerrado el 2026-12-21.** Tareas en [`agents-todo.md`](agents-todo.md).

> Spec: [`SPEC-agents.md`](../SPEC-agents.md) (APROBADA v1.0, 2026-12-20) · Tareas: [`todo.md`](todo.md) → «Módulo `agents`»
> Planes anteriores en [`archive/`](archive/).

## Enfoque

El de `health`, `learning` y `notes`: rebanadas verticales, **un implementador a la vez** (gate local liviano; los archivos de integración nuevos se corren de a uno), rama corta → revisión del commit local (código; **seguridad en A1–A4**, que tocan auth, tokens o entrada no confiable; accesibilidad si toca UI) → **un push** → PR a `main` → los 3 checks verdes verificados antes del merge → deploy y smoke. Trabajo autónomo hasta el **Checkpoint final** (decisión del owner, 2026-12-20); lo no cubierto por la spec: la opción conservadora, anotada en HANDOFF como «decisión autónoma para revisar con el owner».

**Fuente:** cada corte que toque Better Auth, el plugin MCP o el SDK de MCP lee primero la documentación de la versión instalada (`node_modules/…` y Context7), como pide `source-driven-development`; la spec se verificó contra better-auth v1.7.7. Next 16: leer `node_modules/next/dist/docs/` antes de rutas nuevas (`AGENTS.md`).

**Presupuesto E2E:** un solo spec nuevo en todo el módulo (`e2e/agents.spec.ts`, en A5), con su entrada en `SPEC_MODULES` (`["agents", "today"]`). El login OAuth y el MCP se cubren con integración, no con E2E.

## Orden y dependencias

```
A1 Better Auth al día ─> A2 Autorización OAuth ─> A3 MCP de lectura ─> A4 Escritura ─> A5 Bandeja, Hoy y avisos ─> A6 Cierre
```

Todo es secuencial: A2 necesita los plugins que exige la versión nueva, A3 necesita tokens que verificar, A4 escribe por la ruta de A3, A5 muestra lo que A4 guarda y A6 conecta los agentes reales.

- **A1** sube `better-auth` y `@better-auth/passkey` a la misma versión ≥ 1.7.31 (la que pidan como peer `@better-auth/mcp` y `@better-auth/cimd`), sin cambiar comportamiento. Lee el changelog entre 1.7.6 y la nueva, corre las pruebas de auth tocadas (`auth-logs`, passkey, owner) y la integración de auth de a un archivo. Excepción de build local (toca `package.json`). **Owner:** login con contraseña y passkey en el computador y en el iPhone tras el deploy.
- **A2** agrega `jwt()`, `mcp({ loginPage: "/login", consentPage: "/consent", resource, scopes })` y `cimd(...)` antes de `nextCookies()`; tablas del plugin generadas con la CLI de Better Auth y migradas con Drizzle (`0032`, aditiva); rutas `/.well-known/oauth-authorization-server` y `/.well-known/oauth-protected-resource` (las que pida la doc instalada); `/consent` con los alcances en español; Ajustes → Agentes (lista y «Revocar acceso»). El hook `session.create` sigue siendo la barrera: solo el owner obtiene sesión y, por tanto, consentimiento. Revisar que el `before` de `/sign-in/email` no cambie y que el login devuelva al flujo OAuth (`callbackURL`).
- **A3** crea `src/modules/agents/` (manifiesto sin navegación todavía, `lock-keys.ts` con `AGENTS_ADVISORY_SPACE = 11_000`, `scopes.ts`, `defineAgentTool`) y `src/app/api/mcp/route.ts` con `createMcpHandler` + `requireMcpAuth`. Herramientas de lectura por los **contratos** de cada módulo (se agregan lecturas a los `contracts.ts` que falten). **Hito:** Lab conectado desde Claude Code; aquí se responden las preguntas abiertas 1 y 3 de la spec (protocolo y nombre del agente) con una prueba real.
- **A4** migración `0033` (`agent_proposals`, `agent_status`, `agent_events`, `tasks.created_by_agent`), `create_task` (bandeja, tope de 20 al día con lock `(11000, hashtext('agents:quota:<client>'))` primero), `create_proposal`, `withdraw_proposal`, `set_status`, `list_my_proposals`, la marca del agente en Tareas, eventos de auditoría.
- **A5** `/agents` (tira de estado, bandeja, historial, hoja de propuesta con «Aprobar»/«Rechazar» y nota; `ownerAction` y «Deshacer» exacto de la decisión), entrada de navegación (bajo «Más»), tarjeta en Hoy por su contrato, fuente en `reminders` (`registerReminderSource`, clave `agent_proposal:<id>`), el único E2E.
- **A6** `brahua-agents`: `claude mcp add` en el proyecto, perfiles de Lab, Music y Alimentación apuntando al MCP, se retiran `lab/tareas.md` y `music/tareas.md` (lo pendiente se carga como tareas reales); Checkpoint en producción; retrospectiva en `CLAUDE.md`; HANDOFF («Cómo funciona agents»); mapa en «cerrado»; archivo de plan y tareas.

## Riesgos

| Riesgo | Mitigación |
| --- | --- |
| Subir Better Auth rompe el login (owner sin acceso a su app) | Corte propio (A1) sin otros cambios; changelog leído; pruebas de auth e integración; `security-auditor`; deploy en horario en que el owner pueda probar; si falla, revert del PR (las tablas no cambian en A1). |
| El servidor OAuth deja entrar a alguien que no es el owner | El consentimiento exige sesión, y `session.create` solo la da al owner; integración: un usuario sin sesión o de otro email no obtiene código; registro dinámico abierto **apagado**, solo CIMD. |
| Una herramienta filtra finanzas o datos fuera de alcance | Las herramientas leen solo por contratos de los módulos permitidos; ESLint prohíbe a `agents` importar `finance`; prueba que recorre todas las herramientas registradas y falla si alguna nombra una tabla o contrato de finanzas. |
| Token robado o largo | Acceso de 1 h, refresco rotado; revocar borra el consentimiento y los refrescos; nunca se registran tokens ni argumentos (prueba con `console` espiado, como `auth-logs`). |
| Claude Code no habla el protocolo `2026-07-28` | Se prueba en A3 antes de seguir; si falla, se acepta el protocolo anterior en la ruta (opción `legacy` del handler) y se anota en HANDOFF. |
| Un agente en bucle llena la bandeja o despierta Neon | Tope de 20 tareas al día por agente con lock; las lecturas no escriben; medir CU-hora tras A3 y A6 (`neonctl projects get`). |
| Rutas `/.well-known` o `/api/mcp` tapadas por el middleware de sesión o el `matcher` | Revisar el proxy/middleware de `core` en A2 y A3; integración llama a las rutas sin cookie y espera los códigos de la doc (200 en metadatos, 401 con `WWW-Authenticate` en MCP). |
| La navegación nueva y la tarjeta de Hoy cambian capturas y specs | En A5 revisar `e2e/home.spec.ts` y `boardTest`; dispatch de `update-screenshots.yml` justo tras el push. |

## Verificación por corte

Gate local liviano (`prettier --check`, `eslint`, `pnpm typecheck`, unitarias tocadas, el archivo de integración nuevo de a uno) → revisión → un push → CI (build, unit, integración, E2E afectados, axe, capturas) → deploy → smoke. Checkpoints con el owner: **después de A1** (login en el iPhone), **en A3** (Lab conectado de verdad) y el **final** en A6.
