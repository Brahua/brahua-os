# Spec: agents

> Módulo `agents` del [mapa de capacidades](CAPABILITY-MAP.md) · Depende de `core`, `tasks` y `reminders` · Lee de `projects`, `goals`, `learning`, `notes`, `habits`, `health` y `household` · Estado: **CERRADO el 2026-12-21** (APROBADA v1.1 el 2026-12-21; v1.0 el 2026-12-20). v1.1: el trabajo de las marcas vive en **Linear**, no en brahua-os.

## Objetivo

Que mis **agentes de IA** (los de `brahua-agents`: Lab, Music, Alimentación…) trabajen **sobre los datos reales de brahua-os** en vez de sobre archivos sueltos, y que yo decida lo importante desde la app.

- **Dos fuentes, dos papeles:**
  - **Linear** (equipos **LAB** y **MUSIC**) es donde vive el trabajo de las marcas: proyectos de software, sets, lanzamientos y sus tareas. Los agentes lo usan con el **MCP oficial de Linear** (`https://mcp.linear.app/mcp`), conectado directamente desde Claude Code; brahua-os no guarda llaves de Linear ni lo llama.
  - **brahua-os** es mi vida (salud, hábitos, metas, hogar, aprendizaje, notas). Los agentes lo leen como **contexto** (cuánto tiempo y energía tengo, qué me comprometí esta semana), no como su inventario.
- **Servidor MCP** en `https://os.brahua.com/api/mcp`: los agentes leen proyectos, tareas, metas, aprendizaje, notas, hábitos, salud y hogar, y escriben solo por dos caminos: **dejar una propuesta** o **informar su estado**. No crean tareas en brahua-os.
- **Login OAuth:** cada agente se conecta iniciando sesión como owner y aceptando una pantalla de consentimiento. Revocable desde Ajustes.
- **Bandeja de aprobaciones:** las propuestas esperan mi «Aprobar» o «Rechazar» en `/agents`, en Hoy y con un aviso (push o Telegram).
- **Estado de cada agente:** qué está haciendo y cuándo trabajó por última vez. Es la base de la **oficina virtual**, que será otro módulo.

**Fuera de este módulo:** la vista de la oficina (pixel art), ejecutar agentes desde la app o en horarios (siguen corriendo en Claude Code), **finanzas** (decisión del owner: los agentes no las leen), borrar o editar datos existentes por MCP, varios usuarios, y el `ai-assistant` de «Más adelante».

### Historias de usuario

1. En la terminal ejecuto `claude --agent lab` dentro de `brahua-agents`. La primera vez, Claude Code abre el navegador en `os.brahua.com`; entro con mi passkey, veo «**Lab** quiere leer tus proyectos, tareas… y crear tareas y propuestas» y acepto. Desde ahí, Lab se conecta solo.
2. Le pido a Lab la revisión semanal. Lee los proyectos y tareas del equipo LAB en Linear, el estado de los repos, y de brahua-os mi semana (metas, hábitos, lo que vence) como contexto, y me responde con datos reales, no con un archivo desactualizado.
3. Lab crea la tarea «Escribir la spec del MCP» en el equipo **LAB de Linear**. Cuando hago el PR que la menciona, Linear la mueve sola; Lab ve el avance real sin que yo actualice nada.
4. Lab propone «Pausar pet-care: se solapa con Paw Tracker». Me llega «Lab dejó una propuesta: Pausar pet-care» por mi canal de avisos, Hoy muestra «1 propuesta esperando» y en `/agents` leo el contexto, las opciones y la recomendación. Toco **Aprobar** con una nota. La próxima vez que Lab trabaja, lee mi respuesta.
5. En `/agents` veo a Lab «Trabajando · revisión semanal», a Music «Libre · hace 3 días» y el historial de lo que cada uno hizo.
6. En Ajustes → Agentes veo qué agentes tienen acceso y desde cuándo. Revoco a Music: sus llamadas fallan desde ese momento y tiene que volver a pedir permiso.
7. Un agente sin sesión, o con un token de otra app, recibe un 401 y no ve nada.

## Decisiones

**Del owner (2026-12-20):**

| Tema | Decisión |
|---|---|
| Dónde viven las tareas | **Cambió el 2026-12-21:** el trabajo de BRAHUA LAB y BRAHUA MUSIC vive en **Linear** (un equipo por marca, plan gratis: 2 equipos y 250 tareas; se pasa a Basic si se llena). No son áreas de vida y no se fuerzan en brahua-os. brahua-os queda como contexto de mi vida. Se descartaron YouTrack (interfaz), Plane y GitHub Projects (no sirve para Music). |
| Lectura | Proyectos, tareas, metas, aprendizaje, notas, hábitos, salud y hogar. **Finanzas no.** |
| Acceso | **OAuth** (no llaves estáticas). |
| Escritura sin aprobación | Crear tareas **en Linear**, en el equipo de su marca (Lab en LAB, Music en MUSIC). En brahua-os, todo es una propuesta. |
| Avisos de propuestas | Hoy, página `/agents` y push o Telegram (canal elegido en `reminders`). |
| Autonomía | Autónomo hasta el Checkpoint final, como `goals` y `finance`. |

**Técnicas verificadas en la documentación (Context7, better-auth v1.7.7, 2026-12-20):**

| Tema | Decisión |
|---|---|
| Servidor de autorización | Plugin `@better-auth/mcp` (`mcp({ loginPage, consentPage, resource })`) sobre la instancia de Better Auth que ya existe, más `jwt()`. Implementa OAuth 2.1, metadatos de recurso protegido (RFC 9728) y el reto 401 que esperan los clientes MCP. **No** se registra `oauthProvider()` aparte (lo prohíbe la doc). |
| Registro de clientes | `@better-auth/cimd` (Client ID Metadata Document, perfil `mcp-2026-07-28`): el cliente se identifica con una URL y no hace falta registro dinámico abierto. |
| Ruta MCP | `src/app/api/mcp/route.ts`: `createMcpHandler` de `@modelcontextprotocol/server` (SDK v2), envuelto en `requireMcpAuth(auth, …, { resource })`. Solo `POST`; un servidor nuevo por petición (sin estado, encaja con Vercel). |
| Tokens | Acceso 1 h y refresco 30 días (los valores por defecto). Al revocar, el refresco deja de valer y el acceso se corta al instante: `/api/mcp` exige en cada petición que el consentimiento siga vigente y usa solo los alcances que este aún da (2026-12-21). |
| Versión de Better Auth | Hay que **subir `better-auth` y `@better-auth/passkey` de 1.7.6 a ≥ 1.7.31** (peer de `@better-auth/mcp` y `@better-auth/cimd`). Toca auth: va en su propio corte, con `security-auditor` y el login con passkey comprobado en el iPhone. |

**Autónomas, para revisar con el owner** (opción conservadora):

| Tema | Decisión |
|---|---|
| Alcances (scopes) | `brahua:read` (lectura de los módulos permitidos), `brahua:proposals.write`, `brahua:status.write`. `brahua:tasks.create` (en producción desde A2) se retira en A4: ninguna herramienta crea tareas en brahua-os. La pantalla de consentimiento los muestra en español. Finanzas no tiene alcance: no existe herramienta que la lea. |
| Identidad del agente | Todos los agentes de Claude Code comparten un cliente OAuth (`https://claude.ai/oauth/claude-code-client-metadata`, visto en A3): un solo consentimiento y un «Revocar» que corta a todos. Cada escritura lleva un **`agent`** de una lista cerrada (`lab`, `music`, `alimentacion`) que se guarda junto al `client_id`. Ese nombre es **autodeclarado**: sirve para mostrar quién hizo qué, nunca para autorizar, y los topes cuentan por cliente. |
| Linear | Cada agente se conecta a Linear con el MCP oficial, desde Claude Code, con mi cuenta. Puede **crear** tareas y comentar en el equipo de su marca; **preguntar primero** para cerrar, mover de equipo o editar tareas que no creó; **nunca** borrar. Estas reglas viven en los perfiles de `brahua-agents` (Linear no da permisos por agente). |
| Propuesta | Título (≤ 120), contexto, opciones (≤ 3), recomendación y «qué pasa si no se hace», en Markdown (renderizado con `react-markdown` + `rehype-sanitize`, que ya están). Estados: `pending → approved | rejected | withdrawn`. Aprobar **no ejecuta nada**: el agente lee la respuesta y actúa en su siguiente sesión. |
| Estado del agente | `working | waiting | idle`, con una línea de «qué hace» (≤ 80) y `last_seen_at`. Pasa a `idle` solo si no informa nada en 30 min (calculado al leer, sin cron). |
| Avisos | `agents` registra una fuente en `reminders` (`registerReminderSource`): «Lab dejó una propuesta: …», deduplicada por propuesta. Sin montos ni datos sensibles en el texto. |
| Hoy | Una tarjeta «N propuestas esperando» solo si hay alguna; enlaza a `/agents`. |
| Propuestas en brahua-os, no en Linear | Las propuestas son decisiones para mí (pausar un proyecto, cambiar de plan), con aviso, tarjeta en Hoy y respuesta que vuelve al agente; en Linear serían una tarea más. Se quedan en brahua-os. |
| Auditoría | Cada llamada al MCP de brahua-os que escribe queda en `agent_events` (agente, herramienta, id del objeto creado, fecha). Las lecturas no se registran (volumen y cómputo de Neon). Nunca se guardan argumentos completos ni tokens en logs. |
| Coste de Neon | Las llamadas despiertan la base. Uso esperado: unas decenas de llamadas por sesión de agente, pocas sesiones por semana: despreciable frente a la cuota (~0,2 CU-hora al día hoy). |

## Herramientas MCP (contrato v1)

Lectura (`brahua:read`). Devuelven JSON compacto con ids, nunca datos de finanzas:

| Herramienta | Devuelve |
|---|---|
| `list_projects` | Proyectos con estado, área, objetivo, avance y fechas. Filtro por estado. |
| `get_project` | Un proyecto con hitos, tareas, notas y enlaces. |
| `list_tasks` | Tareas por filtro (bandeja, proyecto, vencen antes de, hechas desde). Paginado. |
| `list_goals` | Metas del año, del trimestre y objetivo semanal, con su ritmo. |
| `list_learning` | Cursos y rutas con avance. |
| `search_notes` | Búsqueda en notas (título y extracto). |
| `list_habits` | Hábitos con cumplimiento de las últimas 4 semanas. |
| `get_health_summary` | Resumen de entrenos de las últimas semanas. |
| `list_household` | Lista de compras y limpieza pendiente. |
| `get_today` | Tareas de hoy y vencidas, hábitos del día, proyectos por vencer o bloqueados y objetivo de la semana. Nada de dinero. |
| `list_my_proposals` | Las propuestas del propio agente con su estado y la nota del owner. |

Escritura:

| Herramienta | Alcance | Efecto |
|---|---|---|
| `create_proposal` | `brahua:proposals.write` | Propuesta `pending` y aviso al owner. |
| `withdraw_proposal` | `brahua:proposals.write` | Solo propuestas propias y `pending`. |
| `set_status` | `brahua:status.write` | Estado y línea de «qué hace». |

## Datos

Tablas nuevas (migración aditiva; las de OAuth las genera el plugin):

- `agent_proposals`: id, `agent_client_id`, `agent` (`lab | music | alimentacion`), título, cuerpo (Markdown), recomendación, estado, nota del owner, `decided_at`, timestamps, borrado lógico.
- `agent_status`: `agent` (PK), `agent_client_id`, estado, línea, `last_seen_at`.
- `agent_events`: id, `agent_client_id`, `agent`, herramienta, `object_id`, `created_at`.
- Las tablas de OAuth del plugin (`oauthClient`, tokens, consentimientos) y `jwks`, generadas con la CLI de Better Auth y migradas con Drizzle como el resto.

## Pantallas

- **`/agents`**: arriba, la tira de estado de cada agente (LED: naranja trabajando, blanco esperando, apagado libre); debajo, la bandeja de propuestas pendientes y el historial (aprobadas, rechazadas, retiradas). Cada propuesta abre una hoja con el cuerpo, «Aprobar» y «Rechazar», y una nota opcional.
- **`/consent`**: pantalla de consentimiento OAuth con el nombre del agente y los alcances en español; «Permitir» y «Cancelar».
- **Ajustes → Agentes**: agentes conectados, fecha y alcances, con «Revocar acceso».
- **Hoy**: tarjeta de propuestas pendientes.

Todo con piezas del design system (`Key`, `Sheet`, LEDs y la tira LCD de estado). Si falta una pieza, se diseña en Claude Design primero.

## Comandos

```
nvm use && pnpm install
pnpm dev
pnpm typecheck && pnpm lint && prettier --check .
rtk proxy pnpm vitest run --maxWorkers=2 <archivos tocados>
pnpm db:generate && pnpm db:migrate        # migraciones
npx @modelcontextprotocol/inspector         # probar el MCP en local
claude mcp add --transport http brahua-os https://os.brahua.com/api/mcp   # en brahua-agents
claude mcp add --transport http linear https://mcp.linear.app/mcp         # en brahua-agents
```

Build, la suite completa, integración, E2E, axe y capturas: **solo CI** (regla del repo).

## Estructura

```
src/modules/agents/        → datos, contratos, textos (agents-copy.ts), fuente de avisos, sección de Hoy
src/modules/agents/mcp/    → definición de herramientas (una por archivo) y su mapeo a las capas de datos
src/app/api/mcp/route.ts   → ruta MCP protegida
src/app/(app)/agents/      → página /agents
src/app/(auth)/consent/    → consentimiento OAuth
src/app/(app)/settings/agents/
tests/modules/agents-*.test.ts, tests/integration/agents-*.test.ts, e2e/agents.spec.ts (una sola spec E2E nueva)
```

Las herramientas leen de los otros módulos **por sus contratos** (`contracts.ts`), nunca importando su interior; si a un módulo le falta una lectura, se agrega a su contrato.

## Estilo

Como el resto del repo: código en inglés, UI y docs en español, Zod en cada entrada, `describeError` en logs.

```ts
// src/modules/agents/mcp/create-proposal.ts
export const createProposalTool = defineAgentTool({
  name: "create_proposal",
  scope: "brahua:proposals.write",
  input: proposalInputSchema, // agent, title, body, options, recommendation
  run: async (input, { db, clientId }) => {
    await assertDailyProposalQuota(db, clientId);
    const proposal = await insertProposal(db, { ...input, clientId });
    await recordEvent(db, { clientId, agent: input.agent, tool: "create_proposal", objectId: proposal.id });
    return { id: proposal.id, status: proposal.status };
  },
});
```

## Pruebas

- **Unitarias:** cada herramienta (entrada válida e inválida, alcance faltante, tope diario de propuestas, `agent` fuera de la lista, finanzas inaccesible), estados de propuesta, cálculo de `idle` y textos.
- **Integración (Postgres de prueba):** la ruta MCP con un token firmado de prueba: 401 sin token, 403 sin alcance, `create_proposal` crea una propuesta `pending` con su aviso, revocar invalida el refresco.
- **E2E (una spec):** aprobar y rechazar una propuesta en `/agents` y verla en Hoy.
- **Seguridad:** `security-auditor` en los cortes de auth y de la ruta MCP. Comprobar que ninguna herramienta devuelve datos de finanzas ni tokens.
- **Manual (owner):** conectar Lab desde Claude Code de verdad y hacer el login con passkey en el iPhone después de subir Better Auth.

## Límites

- **Siempre:** alcance comprobado en cada herramienta; escribir en brahua-os solo por las tres herramientas de escritura; migraciones aditivas; propuestas y eventos con el agente que los creó.
- **Preguntar primero:** subir Better Auth (corte propio), cualquier alcance o herramienta nueva, que un agente escriba tareas en brahua-os, leer finanzas; en Linear, cerrar, mover o editar tareas que el agente no creó.
- **Nunca:** borrar datos por MCP (ni en brahua-os ni en Linear); guardar llaves de Linear en brahua-os; registrar tokens o argumentos completos; aceptar clientes sin consentimiento; abrir el registro dinámico de clientes a cualquiera.

## Cortes propuestos (el plan los detalla)

1. **A1 · Better Auth al día:** subir a ≥ 1.7.31 sin cambiar comportamiento; login con contraseña y passkey comprobados.
2. **A2 · Autorización:** `jwt`, `mcp` y `cimd`, tablas de OAuth, `/consent` y Ajustes → Agentes (revocar).
3. **A3 · MCP de lectura:** ruta protegida y las herramientas de lectura. **Hito:** Lab conectado desde Claude Code.
4. **A4 · Propuestas y estado:** `create_proposal`, `withdraw_proposal`, `list_my_proposals`, `set_status` y `agent_events` (sin `create_task` ni columna nueva en `tasks`).
5. **A5 · Bandeja:** `/agents`, tarjeta en Hoy y fuente de avisos.
6. **A6 · Cierre:** perfiles de `brahua-agents` con los dos MCP (Linear para su trabajo, brahua-os para contexto y propuestas) y sus reglas de Linear; migrar a Linear lo que hoy está en `lab/tareas.md`, `music/tareas.md` y `lab/perfil.md` (proyectos de software), y retirar esos archivos; docs y Checkpoint.

## Criterios de éxito

1. Lab, desde Claude Code, se conecta con OAuth y passkey y lista mis proyectos activos reales.
2. Lab crea una tarea en el equipo LAB de Linear y la ve en su siguiente lectura; nunca crea tareas en brahua-os.
3. Una propuesta de Lab genera exactamente un aviso, aparece en Hoy y en `/agents`, y mi decisión con nota vuelve a Lab por `list_my_proposals`.
4. Ninguna herramienta devuelve datos de finanzas; sin token → 401, sin alcance → 403, revocado → falla al instante.
5. El login con contraseña y con passkey sigue funcionando en el computador y en el iPhone después de A1.

## Decisiones autónomas para revisar con el owner

Tomadas durante A2–A5 (detalle en `docs/HANDOFF.md` → «Cómo funciona agents» y en `tasks/archive/agents-todo.md`):

- Tope de **10 propuestas al día por conexión**, compartido por todos los agentes (comparten cliente OAuth).
- **Aceptada por el owner (2026-12-21):** avisos de propuestas con **horas de silencio 22:00–07:00** (Lima): lo que llega de noche, o un aviso que no salió de día, sale a las 07:00, una sola vez; interruptor propio «Propuestas de agentes», encendido por defecto.
- **«Deshacer»** de una decisión durante 24 h desde el aviso; deshacer devuelve la propuesta a pendiente sin nota.
- `/agents`: bandeja de la más antigua a la más nueva, historial de las 50 últimas; un agente libre no muestra su última línea; decidir espera al servidor.
- `/api/mcp` exige el **consentimiento en cada petición** (una consulta más) para que revocar corte al instante; el 401 anuncia `offline_access`.
- Se aceptan clientes MCP del protocolo 2025 sin estado; el cuerpo de `/api/mcp` se limita a 128 KB.

## Preguntas abiertas

1. ~~**Compatibilidad del cliente:**~~ Resuelta en A3: Claude Code conectó; la ruta acepta también el protocolo anterior, sin estado. **Original:** la doc de `@better-auth/mcp` usa el protocolo MCP `2026-07-28` y `legacy: "reject"`. Hay que confirmar en A3 que la versión de Claude Code del owner (2.1.351) habla ese protocolo y el flujo CIMD; si no, se acepta el protocolo anterior en la ruta. **No lo pude verificar sin probarlo.**
2. **Music y Alimentación:** ¿se conectan en este módulo o solo Lab primero? Propuesta: los tres en A6, Lab como piloto en A3.
3. ~~**Nombre de los agentes en el consentimiento:**~~ Resuelta en A3: la pantalla dice «Claude Code» para todos; cada escritura declara su `agent` (ver «Identidad del agente»). **Original:** sale del documento CIMD del cliente; si Claude Code muestra «Claude Code» para todos, haría falta un nombre por agente (p. ej. un parámetro en la URL del MCP). Se decide en A3.
4. **Linear, plan y límite:** el plan gratis tiene 250 tareas para las dos marcas. Falta confirmar si las archivadas cuentan; si se llena, Basic cuesta US$10 al mes.
