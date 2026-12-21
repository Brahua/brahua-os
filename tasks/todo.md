# Tareas

> Módulo en curso: **`agents`** (spec [`SPEC-agents.md`](../SPEC-agents.md) aprobada el 2026-12-20; plan en [`plan.md`](plan.md)). Último cerrado: **`health`** (2026-11-05; [`archive/health-plan.md`](archive/health-plan.md)). Planes y tareas de módulos cerrados en [`archive/`](archive/).

## Módulo `agents` (MCP, bandeja de aprobaciones y estado de agentes): en curso

Cada tarea termina con el gate local liviano en verde, revisión del commit local (seguridad en A1–A4), un push, un PR con los 3 checks verdes y el deploy con smoke. Un solo E2E nuevo en todo el módulo (A5).

- [x] **A1: Better Auth al día** (S; `chore/agents-a1-better-auth`) — en producción (#190); login con contraseña y passkey comprobado por el owner (2026-12-20)
  - Subir `better-auth` y `@better-auth/passkey` a la misma versión ≥ 1.7.31 (peer de `@better-auth/mcp` y `@better-auth/cimd`); leer el changelog desde 1.7.6 y anotar en el PR lo que afecte a hooks, passkey, `onAPIError` o el esquema.
  - Sin cambios de comportamiento ni de tablas (si la versión nueva pide columnas, se para y se consulta al owner).
  - **Aceptación:** login con contraseña y passkey igual que antes; los mismos 401 para cualquier email que no sea el del owner; ningún token en logs.
  - **Verificación:** unitarias de auth tocadas (`tests/lib/auth-logs.test.ts`, passkey, owner); integración de auth de a un archivo; `pnpm build` local (toca `package.json`); `security-auditor`; tras el deploy, **el owner** entra con passkey en el computador y en el iPhone.
- [x] **A2: Autorización OAuth** (M; `feat/agents-a2-oauth`) — depende de A1
  - `jwt()`, `mcp({ loginPage: "/login", consentPage: "/consent", resource: "https://os.brahua.com/api/mcp", scopes })` y `cimd(...)` en `src/lib/auth.ts`, antes de `nextCookies()`; registro dinámico abierto apagado.
  - Tablas del plugin con la CLI de Better Auth → migración aditiva `0032` (Prettier sobre el snapshot); `EXPORTABLE_TABLES` sin tokens.
  - Rutas `/.well-known/*` que pida la doc instalada; `/consent` (nombre del cliente, alcances en español, «Permitir»/«Cancelar»); `/login` vuelve al flujo OAuth tras entrar; Ajustes → Agentes con «Revocar acceso».
  - **Aceptación:** sin sesión, el flujo manda a `/login`; con sesión de owner, `/consent` emite un código; revocar invalida el refresco; los metadatos responden sin cookie.
  - **Verificación:** unitarias (textos de alcances, componentes de `/consent` y Ajustes); integración `tests/integration/agents-oauth.test.ts` (flujo completo con un cliente CIMD de prueba, usuario no owner rechazado, revocación); `security-auditor`; accesibilidad de `/consent`; dispatch de `update-screenshots.yml` si cambian capturas. Sin E2E nueva.
  - **Estado (2026-12-20):** en producción (#192), con el OK del owner. Los metadatos OAuth responden en os.brahua.com.
  - **Decisiones autónomas para revisar con el owner:** (1) `AGENT_CLIENT_HOSTS` vacío: ningún agente puede conectarse hasta que A3 confirme el host del documento CIMD de Claude Code (pregunta abierta 3); evita que cualquiera haga que el servidor pida URLs y guarde clientes antes de entrar (auditoría M1). (2) «Revocar acceso» es de un toque, sin confirmación ni deshacer: el agente solo vuelve a pedir permiso. (3) En loopback el puerto del `redirect_uri` puede cambiar (RFC 8252); ruta y host, no.
- [ ] **A3: MCP de lectura** (M; `feat/agents-a3-mcp-read`) — depende de A2
  - `src/modules/agents/` (`module.ts`, `lock-keys.ts` con `AGENTS_ADVISORY_SPACE = 11_000`, `scopes.ts`, `define-agent-tool.ts`, `mcp/*.ts` una herramienta por archivo); `src/app/api/mcp/route.ts` (`createMcpHandler` + `requireMcpAuth`, solo `POST`).
  - Herramientas de lectura de la spec por los `contracts.ts` de cada módulo (agregar las lecturas que falten en su contrato); regla de ESLint: `agents` solo importa contratos y nunca `finance`.
  - **Aceptación:** sin token 401 con `WWW-Authenticate`; sin `brahua:read` 403; `list_projects` devuelve los proyectos reales; ninguna herramienta expone finanzas.
  - **Verificación:** unitarias por herramienta (entrada válida e inválida, alcance); prueba que recorre las herramientas registradas contra finanzas; integración `agents-mcp-read.test.ts` (token firmado de prueba); `npx @modelcontextprotocol/inspector` en local; `security-auditor`. **Checkpoint con el owner:** conectar Lab desde Claude Code en producción y responder las preguntas abiertas 1 y 3 de la spec.
  - **Estado (2026-12-20):** hecho en local y revisado (código, seguridad, pruebas); PR pendiente de CI y del OK del owner para el merge (la ruta es una frontera de autenticación). 10 herramientas de lectura; `module.ts` y `lock-keys.ts` pasan a A4/A5 (aún no hay página `/agents` ni escrituras). El inspector no se usó: la integración ejercita el protocolo real por HTTP.
  - **Pregunta abierta 3 respondida:** Claude Code se identifica con `https://claude.ai/oauth/claude-code-client-metadata` (`client_name` «Claude Code», `redirect_uris` loopback). La lista pasa de hosts a client_ids exactos (`AGENT_CLIENT_IDS`) con solo ese documento.
  - **Decisiones autónomas para revisar con el owner:** (1) se aceptan clientes del protocolo anterior (2025) sin estado, el valor por defecto del SDK, en vez de `legacy: "reject"`; se revisa en el checkpoint (pregunta abierta 1). (2) `list_my_proposals` pasa a A4 (necesita la tabla de propuestas). (3) `get_today` no reutiliza el briefing (incluye pagos). (4) `get_health_summary` no incluye las notas de las sesiones. (5) `list_goals` no asienta logros (la página sí): una lectura de agente no escribe. (6) `/api/auth/token` (JWT de sesión del plugin `jwt`, sin uso) queda desactivado (auditoría L1). (7) cuerpo de `/api/mcp` limitado a 64 KB por `Content-Length` (auditoría L2).
  - **Para A4 (auditoría):** todos los agentes de Claude Code comparten `client_id`, así que un nombre por agente (parámetro de URL o argumento) es autodeclarado: sirve para mostrar, no para autorizar (I5). M2: las herramientas reciben un `db` que podría consultar finanzas sin importar nada; la frontera hoy es la regla de imports más la revisión; evaluar un rol de Postgres sin permisos en finanzas o prohibir `db.query`/`sql` en `agents`. La revocación tarda hasta 1 h (tokens JWT verificados en local).
- [ ] **A4: Propuestas y estado** (M; `feat/agents-a4-write`) — depende de A3 · **ajustado por SPEC v1.1 (Linear, 2026-12-21)**
  - Migración `0033`: `agent_proposals`, `agent_status`, `agent_events` (con `agent`: `lab | music | alimentacion`); sin columna en `tasks`; revisar `e2e/support/*` (`truncate`) por las FKs nuevas.
  - `create_proposal` (tope diario por cliente con el lock del cupo primero), `withdraw_proposal`, `set_status`, `list_my_proposals`; evento por cada escritura. Retirar el alcance `brahua:tasks.create` (consentimiento y `AGENT_SCOPES`). Cerrar M2 de la auditoría de A3 (que `agents` no pueda consultar tablas sin pasar por contratos).
  - **Aceptación:** la propuesta que pasa el tope del día se rechaza con un mensaje claro; un agente no puede retirar la propuesta de otro; `idle` sale tras 30 min sin informar.
  - **Verificación:** unitarias (cupo, estados, `idle`, textos); integración `agents-mcp-write.test.ts` (concurrencia del cupo con control positivo, propiedad de propuestas, `agent` fuera de la lista, `CHECK` crudos); `security-auditor`. Sin E2E nueva.
  - **Estado (2026-12-21):** hecho en local y revisado (código y pruebas, seguridad); PR pendiente de CI y del OK del owner (toca alcances OAuth). Migración `0033` (sin FKs); herramientas `create_proposal`, `withdraw_proposal`, `list_my_proposals`, `set_status`; `agent-status.ts` con `effectiveState` (sin lector hasta A5).
  - **Decisiones autónomas para revisar con el owner:** (1) tope de **10 propuestas por día y por conexión**, compartido por todos los agentes (comparten cliente OAuth); las retiradas cuentan. (2) `set_status` anota un evento solo si cambia el estado, la línea o el cliente (auditoría M2). (3) Markdown de las propuestas sin caracteres de control ni de formato (bidi, espacios de ancho cero), salvo los que usan los emoji. (4) Los largos se cuentan en caracteres como Postgres (`char_length`), no en unidades UTF-16. (5) Cuerpo de `/api/mcp` hasta 128 KB (una propuesta de 10 000 caracteres escapados cabe). (6) Un token sin cliente responde 401; los alcances que la app ya no conoce se ignoran (`brahua:tasks.create` sigue en el consentimiento y en los tokens de refresco ya emitidos: inerte; no se limpia la base).
  - **Para A5 (auditorías):** el nombre `agent` es autodeclarado: mostrarlo como tal y no usarlo para nada de seguridad; avisos agrupados o respetando horas de silencio (10 al día como techo); mostrar la URL de los enlaces del cuerpo; `decided_at` con el `now` de la petición para el deshacer exacto. **Backlog:** retención de `agent_events` (p. ej. 90 días).
- [ ] **A5: Bandeja, Hoy y avisos** (M; `feat/agents-a5-inbox`) — depende de A4
  - `/agents` (tira de estado con LEDs, bandeja, historial, hoja con «Aprobar»/«Rechazar» y nota, `ownerAction`, «Deshacer» exacto de la decisión), navegación bajo «Más», tarjeta «N propuestas esperando» en Hoy por su contrato, fuente `agent_proposal:<id>` en `reminders`.
  - El único E2E: `e2e/agents.spec.ts` (aprobar y rechazar con nota; la tarjeta de Hoy aparece y desaparece), entrada en `SPEC_MODULES`, `boardTest` y `@today-tasks` si aplica.
  - **Aceptación:** una propuesta nueva genera exactamente un aviso; la decisión vuelve por `list_my_proposals`; sin propuestas, Hoy no cambia.
  - **Verificación:** unitarias y de componentes; integración de la fuente de avisos (una sola entrega por propuesta y canal); E2E (primer run por `update-screenshots.yml`); revisar `e2e/home.spec.ts`; accesibilidad.
  - **Estado parte B (2026-12-21):** aviso `agent_proposal` (fuente, migración `0034`, interruptor en Ajustes → Avisos) y tarjeta «N propuestas esperando» en Hoy hechos en `feat/agents-a5-notify`; commit local sin push, pendiente de revisión y de la parte A. Al hacer push: despachar `update-screenshots.yml` (cambia la captura de Ajustes → Avisos).
  - **Decisiones autónomas para revisar con el owner (parte B):** (1) horas de silencio 22:00–07:00 Lima: lo que llega en ellas sale a las 07:00 (una sola vez por propuesta y canal). (2) Interruptor propio «Propuestas de agentes», encendido por defecto. (3) Tarjeta de Hoy por raíz de composición en `src/lib`, sin registro.
  - **Estado parte A (2026-12-21):** hecha en local (página `/agents`, decisiones con «Deshacer» exacto, navegación, `e2e/agents.spec.ts` con el caso de la tarjeta de Hoy); rebasada sobre la parte B (#201); gate local verde; pendiente de push.
- [ ] **A6: Cierre** (S; `docs/agents-close` + commit en `brahua-agents`) — depende de A5
  - `brahua-agents`: MCP de Linear y de brahua-os en el proyecto; perfiles de Lab y Music con sus reglas de Linear (crear y comentar en su equipo; preguntar antes de cerrar o mover; nunca borrar) y brahua-os como contexto; Alimentación solo con brahua-os. Se retiran `lab/tareas.md` y `music/tareas.md`, y los proyectos de software de `lab/perfil.md` pasan a Linear (equipos LAB y MUSIC, creados por el owner).
  - Checkpoint final en producción (datos `[QA]` borrados después), retrospectiva en `CLAUDE.md`, «Cómo funciona agents» en HANDOFF, mapa en «cerrado», plan y tareas a `archive/agents-*.md`, medición de CU-hora de Neon.
  - **Aceptación:** los criterios de éxito 1–5 de la spec, comprobados o diferidos por el owner.

## Módulo `health` (Entreno): cerrado el 2026-11-05

Spec [`SPEC-health.md`](../SPEC-health.md); plan y tareas archivados en [`archive/health-plan.md`](archive/health-plan.md) y [`archive/health-todo.md`](archive/health-todo.md) (con el párrafo del Checkpoint). Spec y plan (#177), E1 catálogo y rutinas (#178), E2 sesión (#179), E3 récords e historial (#180) y E4 hábito, Hoy, revisión y E2E (#181) están en producción; E5 (#182) aplica los hallazgos del Checkpoint y cierra. El hábito «Gimnasio» existe y está enlazado. **Pendiente del owner:**

- Pasar sus rutinas reales para cargarlas (nombres, ejercicios, series objetivo y descanso).
- Confirmar en el iPhone la sesión con una mano, la barra de descanso (Safari del iPhone no vibra) y la tarjeta de Hoy.
- Revisar las decisiones autónomas, consolidadas en `docs/HANDOFF.md` → «Cómo funciona health» (E1–E5) y en `SPEC-health.md` → «Decisiones autónomas para revisar con el owner»; también las 3 veces por semana de «Gimnasio».

### `health` → backlog consolidado

- **Fuera de v1 por la spec:** peso corporal y medidas, metas por ejercicio (fuente nueva en `goals`), mapa de músculos (MuscleMap, MIT: convertir los trazos nosotros), imágenes o GIFs (Gym visual, licencia por archivo; nunca en git, solo en almacenamiento privado), instrucciones paso a paso, RPE/RIR, drop sets y superseries, aviso del descanso con la pantalla bloqueada (push), registrar por Telegram, registrar una sesión pasada desde cero, sugerencias de progresión, sueño y alimentación.
- **Lecturas de récords:** hoy cada pantalla lee todas las series hechas de los ejercicios implicados y calcula en TS (`records-data.ts`), y `finishSession` lo hace dentro de su transacción. Si el historial crece, reducir en SQL a lo mejor de cada ejercicio por métrica antes de la ventana y traer solo las sesiones de la página.
- **1RM mostrado a 0,5 kg (decisión autónoma para revisar con el owner):** se compara exacto pero se muestra redondeado, así que un récord nuevo puede leerse igual que el anterior («79 kg» → «79 kg»). Opciones: un decimal más cuando choque, o redondear antes de comparar.
- **Copias a las series vacías (E5):** se guardan desde el cliente, una llamada por serie, por la cola de E2; si en el uso real se ven lentas con mala señal, pasarlas a una sola acción del servidor.
- **Atrás/Adelante en `/health`:** las acciones de la sesión no revalidan la lista (para no volver a dibujar la sesión abierta); el navegador puede mostrar `/health` de su caché al volver atrás. Revisar si molesta.

## Módulo `notes` (Notas): cerrado el 2026-11-03

Spec [`SPEC-notes.md`](../SPEC-notes.md); plan y tareas archivados en [`archive/notes-plan.md`](archive/notes-plan.md) y [`archive/notes-todo.md`](archive/notes-todo.md) (con el párrafo del Checkpoint). N1 notas y editor (#172), N2 enlaces (#173), N3 línea → tarea, captura y pie (#174) y N4 búsqueda y E2E (#175) están en producción; N5 (`feat/notes-n5`) corrige el hallazgo del Checkpoint (el extracto de la lista mostraba la sintaxis cruda de los enlaces) y cierra. **Pendiente del owner:**

- Confirmar en el iPhone el selector `[[` con el teclado abierto, el guardado automático al salir de la app instalada y la captura «Nota».
- Revisar las decisiones autónomas, consolidadas en `docs/HANDOFF.md` → «Cómo funciona notes → Decisiones autónomas para revisar con el owner».

### `notes` → backlog consolidado

- **Fuera de v1 por la spec:** `@` para marcar hábitos, carpetas y etiquetas, imágenes y adjuntos, historial de versiones, plantillas con preguntas guía, notas de la semana en la revisión semanal, búsqueda global (⌘K), `/nota` por Telegram, IA y audio → texto, e importación desde Notion (un script a pedido si el owner quiere traer algo puntual). El grafo quedó descartado con el owner (2026-10-06).
- **Backlinks que no coinciden con el render:** «Aparece en» y «Enlazada desde» cuentan cualquier texto `[[type:<id>|` del cuerpo (`LIKE`), también un enlace mal formado, escapado con `\` o dentro de código, que el renderizador dibuja como texto. Si molesta: parsear al leer o una tabla de enlaces; con más de 5 000 notas, índice trigram o tabla (decisión de la spec).
- **Atrás/Adelante muestra la lista o Hoy de antes** (N1): guardar el cuerpo no revalida (para no volver a dibujar la nota abierta) y el navegador restaura `/notes` y `/` de su caché al volver atrás; una navegación normal las vuelve a pedir. Revisar si molesta en el uso real.
- **Casillas `- [ ]` dibujadas (inertes) junto a las vivas** (revisión de N3): un ítem `- [ ]`/`- [x]` es una casilla de solo lectura con «Convertir en tarea» al lado, mientras que `- [[task:…]]` lleva la casilla real; decidir con el owner si las dibujadas deben verse distintas o desaparecer.
- **Selector `[[` y el teclado del iPhone:** la lista se desplaza a la vista y mide como máximo el 40 % de `visualViewport`, pero no se ancla al borde del teclado; si el owner ve que lo tapa, anclarla.
- **320 px en un navegador real:** el Checkpoint no pudo cambiar el tamaño de la ventana; lo cubre el E2E `@responsive` (resultados y nota). Mirar a 320 px el selector de captura de tres opciones («Tarea · Gasto · Nota») y la fila de acciones de la nota.
- **Área con `<select>` nativo** en la lista y la nota (no el `RadioGrid` de otros módulos).
- **El «Deshacer» de la captura deja vacía la nota del día que creó** (no la borra): se lista como «Sin texto todavía» hasta que se escriba o se elimine.
- **Buscar mientras se escribe** (hoy al Enter o con «Buscar»: cada búsqueda es un render del servidor): evaluar con el uso real.
- **Un uuid escrito a mano en mayúsculas** dentro de `[[…]]` queda como texto (el selector siempre inserta minúsculas).
- **Deuda técnica que salió en las revisiones de `notes`** (en «Backlog técnico», cruza módulos): espacios de advisory lock repetidos, tope de anidamiento de Markdown antes de parsear, `statement_timeout` global en el pool y texto del usuario en los logs vía `DrizzleQueryError` fuera de `searchNotes`.
- **Filas que quedaron de prueba en producción:** el Checkpoint borró desde la app (borrado lógico) la nota del día del 2026-11-03, la nota «[QA] Apuntes de prueba» y la tarea `[QA] llamar al banco`; no se ven y quedan en el respaldo.

## Módulo `learning` (Aprendizaje): cerrado el 2026-11-02

Spec [`SPEC-learning.md`](../SPEC-learning.md); plan y tareas archivados en [`archive/learning-plan.md`](archive/learning-plan.md) y [`archive/learning-todo.md`](archive/learning-todo.md) (con el párrafo del Checkpoint). L1 frentes y temario (#165), L2 tiempo y sesiones (#166) y L3 Hoy, proyectos, revisión y E2E (#167) están en producción; L4 (`feat/learning-l4`) corrige los dos hallazgos del Checkpoint (ancho de «Sesiones» y «tareas y frentes» en el avance del proyecto) y cierra. **Pendiente del owner:**

- Confirmar en el iPhone la tarjeta «Sigue con» de Hoy y el cronómetro (que siga corriendo tras cerrar la app instalada).
- Revisar las decisiones autónomas de `docs/HANDOFF.md` → «Cómo funciona learning» (L1–L4).
- Cargar los frentes reales con el agente, por la interfaz (como en «Mi hogar»): títulos, temarios, proyecto, meta semanal y fecha objetivo.

### `learning` → backlog consolidado

- **Fuera de v1 por la spec:** hábito enlazado («Estudiar»), una fuente nueva en `goals`, Pomodoro con avisos, sincronizar con Platzi/Udemy o leer sus páginas, notas de estudio (van a `notes`), tarjetas de repaso, avisos nuevos de `reminders` (p. ej. «Te faltan 1 h 40 esta semana» el viernes), registrar una sesión por Telegram y estadísticas largas (heatmap anual).
- **Temario con secciones o subpasos:** hoy es una lista plana (supuesto 2 de la spec); un curso largo con módulos se pega con los nombres de los módulos como pasos.
- **Revisión semanal del estudio más allá de la cifra:** hoy «Logros» muestra solo los minutos de la semana; quedan por frente, contra la meta y el paso más avanzado (sin comparaciones que culpen).
- **Editar una sesión:** hoy se quita y se anota de nuevo (decisión autónoma de L2); cambiar minutos o día en la fila.
- **Orden manual de frentes** dentro de cada estado (hoy por llegada) y **«Deshacer» al crear** un frente (hoy se elimina desde su página).
- **Cronómetro de un frente que no está en curso en Hoy:** hoy solo sale en `/learning` («Cronómetro en marcha»).
- **«Cerrar proyecto» cuenta los frentes como tareas:** la confirmación dice «Quedan … 3 tareas abiertas» con lo abierto de todas las fuentes (`openWork` suma tareas y frentes); nombrar las unidades como el avance (`units`).
- **Unidades del avance en el card:** la tarjeta de `/projects` no muestra el sufijo visible (solo el nombre accesible lo dice); evaluar si conviene.
- **Intermitente en CI:** la corrida despachada de L3 (tras el commit de capturas) falló en 7 pruebas de acciones de `tests/integration/reminders-push.test.ts` sin tocar `reminders`; la corrida del PR sobre el mismo head pasó. Si se repite, investigar el orden o el estado compartido de esa prueba.
- **Filas que quedaron de prueba en producción:** el Checkpoint eliminó su frente `[QA]` desde la app (borrado lógico, con sus pasos y sesiones dentro); no se ve y queda en el respaldo.

## Módulo `finance-resumen-charts`: revertido el 2026-10-17 (decisión del owner)

La dona por categoría (R1, #153) y las barras por medio de pago (R2, #154) se usaron unos días y **no gustaron**: se volvió a la barra apilada y a la lista compacta de medios de pago (`feat`→`revert/finance-resumen-charts`). El spec [`SPEC-finance-resumen-charts.md`](../SPEC-finance-resumen-charts.md) se conserva en el historial de git (commit `0e612ac`) por si se retoma con otro diseño. Se mantiene el ajuste del total único (#155).

**Ajuste posterior (`feat/finance-header-dedup`, 2026-10-16, decisión del owner):** el total del mes se decía dos veces (la cabecera y la tarjeta «Gastado»). Se queda el de la cabecera (se ve en «Resumen» y «Gastos» y lleva el delta, «Día n de m» y el aviso de USD); «N gastos» pasa a su línea de contexto, la tarjeta «Gastado» y la miniatura de 6 meses desaparecen y «Pendiente de pagar» ocupa la fila.

## Módulo `hitos-agrupan-tareas` (un hito es una fase que se completa con sus tareas): cerrado el 2026-10-18

Spec: [`SPEC-hitos-agrupan-tareas.md`](../SPEC-hitos-agrupan-tareas.md) (aprobado el 2026-10-17). Un implementador a la vez; gate local liviano; push una sola vez por corte; a lo sumo **una** E2E nueva (en H2); la migración de datos solo con respaldo verificado.

- [x] **H1: Estado derivado y conteo por hito** (`feat/hitos-agrupan-tareas`): `milestone-state.ts` (puro: `empty`/`inProgress`/`complete`, `completedWithin`, `phaseChange`), conteo de tareas por hito (`countMilestoneTasks`) y su respuesta por el contrato (`milestoneCountsFor` en la fuente de avance y `contributedMilestones` en `projects`). Aditivo: nada cambia aún para el usuario.
- [x] **H2: Plan y cierre de fase** (`feat/hitos-h2`): el avance del proyecto sale solo de las tareas; el hito pierde su casilla (ícono de estado derivado y «N de M tareas»); «Hito «X» completo.» al cerrar la última tarea; `weekly-review` cuenta el hito por su última tarea; recurrentes fuera de los hitos (validación + CHECK `tasks_milestone_not_recurring_check`); migración `0023` (hito vacío → una tarea; recurrentes sin hito). **Decisión autónoma para revisar con el owner:** Hitos y Tareas siguen como dos secciones contiguas, sin la sección «Plan» unificada del spec. Falta al cerrar: respaldo verificado de producción antes del deploy.
- [x] **H3: Limpieza** (`feat/hitos-h3`): migración `0024` quita `project_milestones.done_at` (con el OK del owner, que además dispensó el respaldo, 2026-10-18). El «hecho» de un hito en las opciones del detalle de tarea se deriva de sus tareas.

## Módulo `finance-motion` y extensión `finance-gastos`: cerrados el 2026-10-15

Plan y tareas archivados en [`archive/finance-motion-plan.md`](archive/finance-motion-plan.md) y [`archive/finance-motion-todo.md`](archive/finance-motion-todo.md). M1–M5 (#140–#145), el ajuste de estructura «Recurrentes» (#149) y `finance-gastos` G1–G2 (#150, #151) están en producción. **Pendiente del owner** (detalle en `docs/HANDOFF.md`): confirmar en el iPhone la fluidez, el toque en el gráfico y el anillo de «Pagado»; decidir qué hacer con el JS añadido a `/finance` (+42 kB gz medidos contra la meta de 25); revisar las decisiones autónomas de ambos specs. **Siguiente:** gráficos por categoría y por medio en «Resumen» (diseño primero en Claude Design, después spec) y `health`.

## Módulo `finance-email` (gastos desde correos): cerrado el 2026-10-14

Plan y tareas archivados en [`archive/finance-email-plan.md`](archive/finance-email-plan.md) y [`archive/finance-email-todo.md`](archive/finance-email-todo.md). E1 (#129), E2 (#130), E3 (#131), E4 (#132), E5 (#134), E6 (#136) y los arreglos del primer uso real (#133, #135, #137) están en producción. **Pendiente del owner:** revisar las decisiones autónomas de `docs/HANDOFF.md` → «Cómo funciona finance-email». **Siguiente: `health`** (sin spec todavía).

### `finance-email` → backlog consolidado
- **Quitar un comercio aprendido por error:** hoy «Deshacer» conserva el alias; se quita editando el pago recurrente (campo nuevo en la hoja de edición).
- **Actualizar el monto previsto del pago recurrente** cuando el cobro cambia (hoy solo se corrige el gasto del período).
- **Permiso más estrecho en Google:** `GmailApp` pide `https://mail.google.com/`; el servicio avanzado de Gmail permitiría `gmail.readonly`.
- **Mapa «comercio → categoría»** aprendido de lo que el owner registra (hoy la categoría se elige al confirmar).
- **Aviso por Telegram** de sugerencias nuevas con botón «Registrar» (el owner dijo que basta la sección de Finanzas).
- **Registro directo** de formatos conocidos y completos (hoy todo pasa por confirmación).
- **Interbank, Scotiabank u otro buzón** que no sea Gmail; **IA** para formatos nuevos (fuera de v1 por decisión).
- **Limpieza de sugerencias decididas a los 90 días en el tick** (en la spec, no implementada): hoy se acumulan, sin efecto visible.
- **Fixtures con los formatos reales:** cada vez que un banco cambie un correo, el primer síntoma es «No pude leerlo»; añadir el caso anonimizado a `tests/modules/finance-email/fixtures.ts`.

## Módulo `weekly-review`: cerrado el 2026-10-14

Plan y tareas archivados en [`archive/weekly-review-plan.md`](archive/weekly-review-plan.md) y [`archive/weekly-review-todo.md`](archive/weekly-review-todo.md). W1–W4 en producción (#117–#120). **Siguiente: `household`** (Hogar, sin spec todavía) y después `health`.

## Módulo `household` (Hogar): cerrado el 2026-10-14

Plan y tareas archivados en [`archive/household-plan.md`](archive/household-plan.md) y [`archive/household-todo.md`](archive/household-todo.md). H1 limpieza (#124), H2 compras (#125) y H3 recetas con el E2E (#126) están en producción; H4 (cierre) trae el script de importación y este cierre. **Siguiente: `learning`** (sin spec todavía: se arranca con `spec-driven-development`), luego `notes` y al final `health` (nuevo orden del owner, 2026-10-29: la salud la desarrolla en otra app).

### `household` → backlog consolidado

- **Importar las limpiezas desde Notion (a pedido del owner):** el script `pnpm db:household:import <archivo.json> [--dry-run]` está listo y probado; falta que el owner lo pida. Pasos: exportar «Limpieza» a un JSON fuera del repo (formato en la cabecera de `scripts/household-import.ts`), respaldo verificado, `--dry-run` y luego el import. Productos y recetas se cargan a mano (decisión del owner).
- **Cambiar la categoría o el nombre de un producto:** hoy un producto conocido conserva su categoría y no hay forma de cambiarla desde la lista (olvidarlo y volver a añadirlo la cambia). Editar categoría y nombre en la fila.
- **Categorías y zonas editables:** las 8 categorías son fijas en código y las zonas salen de las etiquetas en uso (renombrar una zona es renombrar su etiqueta en `/tasks`).
- **Editar una limpieza desde Hogar:** hoy se edita en su página de `/tasks`; «Quitar» elimina la tarea y corta la serie. Una pausa reactivable necesitaría un estado nuevo en `tasks`.
- **Contratos de `tasks` acotados:** `completeModuleTask`, `deleteModuleTask`… aceptan cualquier id de tarea (es un solo dueño, no es un hueco); si se quiere, exigir la etiqueta `limpieza` en la acción.
- **«Receta de hoy» en Hoy** y **plan semanal / ingredientes → lista de compras:** fuera de v1 por decisión del owner.
- **Anunciar tras cerrar la hoja de «Añadir limpieza»:** el aviso se dice con la hoja abierta (la página está `aria-hidden`); `recipes-screen` ya lo hace tras cerrar, falta igualarlo.
- **«Deshacer» dos veces seguidas** puede anunciar dos veces el mismo mensaje (las acciones son idempotentes).
- **E2E y la medianoche de Lima:** `e2e/household.spec.ts` calcula el día con el reloj del proceso de prueba (`todayWeekday`); un run que cruce las 00:00 de Lima puede fallar «Para hoy» (reintentar). Lo mismo le pasó a `projects`, `task-views` y `today-projects` el 2026-10-14 a las 05:00 UTC.
- **Filas que quedaron de prueba en producción:** el Checkpoint dejó, borradas por la app (borrado lógico), una tarea `[QA] Limpiar inodoro` (y su ocurrencia), un producto `[QA] Leche` y una receta `[QA] Arroz con pollo`; no se ven y están en el respaldo.

## Módulo `goals`: cerrado el 2026-10-13

Plan y tareas archivados en [`archive/goals-plan.md`](archive/goals-plan.md) y [`archive/goals-todo.md`](archive/goals-todo.md). G1–G4 en producción (#111–#114). **Siguiente: `weekly-review`** (sin spec todavía: se arranca con `spec-driven-development`).

## Corte `polish` (benchmark rimu, decidido con el owner el 2026-10-06)

Mejoras cortas a módulos cerrados que salen de [`docs/benchmark-rimu.html`](../docs/benchmark-rimu.html) (§7 "Oportunidades", con problema, propuesta, principios y criterio de aceptación de cada una). Se hacen **antes de `reminders`**, un PR por ítem, en este orden (prioridad = impacto × frecuencia ÷ esfuerzo). Dependencias nuevas aprobadas por el owner: `motion` y `canvas-confetti`.

- [x] **`postpone-one-tap` — "Mover a mañana" desde Hoy (16, S):** (PR #86, `feat/postpone-one-tap`) acción `postponeTask(id, to)` en `tasks`; tecla "Mañana" (44 px) y menú "Otro día…" en las filas de `/` y de la vista Hoy; deslizar a la izquierda en el celular (con `motion`, solo horizontal con umbral, el botón como alternativa accesible); optimista con "Deshacer"; una recurrente mueve solo esta ocurrencia. E2E con `@today-tasks`.
- [x] **`task-time` — Hora opcional en tareas (12, S):** (`feat/task-time`; decisiones para revisar en `docs/HANDOFF.md` → "Cómo funciona polish → task-time") columna aditiva `due_time` (hora de Lima); campo en el detalle; en `/` y en Hoy las tareas con hora van primero ordenadas por hora y la muestran; sin duración ni bloques. Prerequisito de `reminders`.
- [x] **`capture-nl-dates` — Lenguaje natural al capturar (10, M): (`feat/capture-nl-dates`; decisiones para revisar en `docs/HANDOFF.md` → "Cómo funciona polish → capture-nl-dates")** función pura `src/lib/natural-date.ts` (sin IA ni dependencia): "hoy", "mañana", "pasado", días de la semana, "el 15", "15 oct", "en 3 días", "10am", "16:30"; para gastos, el primer número con coma o punto es el monto ("12.50 café", "USD 95 claude"). Vista previa en la LCD bajo el campo ("→ Vence el vie 10 · 10:00"), cancelable con un toque; lo interpretado sale del título. Mismo parser en la bandeja y, con `reminders`, en el bot de Telegram. Tabla de casos grande (día de Lima, medianoche, cambio de mes).
- [x] **`greeting-variants` — Saludo con estado (10, S):** (`feat/greeting-variants`; ver `docs/HANDOFF.md` → "Cómo funciona polish → greeting-variants") segunda línea bajo el saludo de `/` por franja (mañana / tarde / noche) y estado (nada hecho / algo / todo / vacío), 3–4 variantes por combinación con `variantForDay`; lista negra de palabras ("todavía", "solo", contadores de lo que falta) comprobada en un test.
- [x] **`habit-skip-day` — "Saltar hoy" (9, S):** (PR de `feat/habit-skip-day`; decisiones para revisar en `docs/HANDOFF.md` → "Cómo funciona polish → habit-skip-day") tecla en la hoja de opciones del pad (y, en `/`, en una hojita propia de la esquina) que crea una pausa de un día (hoy, motivo "Descanso") reutilizando `habit_pauses`; LCD "«Gimnasio» descansa hoy · Deshacer"; no aparece si el día ya está en pausa; el detalle muestra "N días saltados este mes" como dato.
- [x] **`installments` — Cuotas que terminan solas (6, S):** columna aditiva `installments_total` en `finance_recurring_payments`; "Termina después de N pagos" en la hoja (mensual); `schedule.ts` no genera períodos tras el N-ésimo; lista "Cuota 3 de 6"; al pagar la última se archiva con "Deshacer"; editar N por debajo de las pagadas se rechaza (lección de F2). Hecho en `feat/installments` (PR; decisiones para revisar en `docs/HANDOFF.md` → "Cómo funciona polish → installments").
- [x] **`evening-close-ritual` — Cierre del día cuando quedó algo (10, M):** (`feat/evening-close-ritual`; ver `docs/HANDOFF.md` → "Cómo funciona polish → evening-close-ritual") desde las **20:00** (preferencia editable) la cabecera de `/` pasa a modo cierre: primero lo logrado ("Hoy: 4 hábitos · 3 tareas · 1 pago", NumberFlow), luego una sola pregunta "Quedan 2 tareas. ¿Las pasamos a mañana?" con "Mañana" (usa `postponeTask` en lote) y "Dejar aquí"; hábitos solo como "4 de 5"; mensajes variados sin culpa. Necesita `postpone-one-tap`.
- [x] **`celebration-milestones` — Hitos con movimiento (4, S):** (`feat/celebration-milestones`; ver `docs/HANDOFF.md` → "Cómo funciona polish → celebration-milestones") `canvas-confetti` monocromo con el color del área en 30+ (≤ 800 ms, nunca con movimiento reducido); el número de racha con NumberFlow en cada toque. Cierra el ítem "Confeti en hitos de racha" del backlog.

Quedan en el backlog (abajo, sección "Del benchmark") los de menor prioridad: `ics-feed`, `task-checklist`, `habit-heatmap-year`.

## Backlog técnico

- **Flake en `e2e/reminders.spec.ts:275` («Canal de avisos»):** en la corrida de `main` de #182 (2026-11-05) no apareció «Este dispositivo no recibe avisos por push.» (1 de 499); el reintento del job pasó sin cambios y el mismo spec había pasado en `main` con #181. Si se repite, revisar la espera tras apagar el push en ese dispositivo.

- [ ] **Espacios de advisory lock repetidos** (visto en la revisión de N1, 2026-11-03): `FINANCE` y `GOALS` usan los dos `5000`, y `PUSH` y `WEEKLY_REVIEW` los dos `6000`. Hoy no chocan (las segundas claves son distintas), pero el espacio debía separar módulos: darle a cada uno el suyo y anotar la tabla de espacios en un solo lugar.
- [ ] **Markdown: tope de anidamiento de bloques antes de parsear** (revisión de N3, 2026-11-03; existe desde antes de N3): un texto con `> ` anidado unas 25 000 veces desborda la pila del render (notas, proyectos y tareas). Cortar o rechazar más de N niveles antes de pasar el texto al parser.
- [ ] **`statement_timeout` global en el pool** (revisión de N4, 2026-11-03): hoy solo la búsqueda de notas pone `SET LOCAL statement_timeout = '5s'` en su transacción. Evaluar un tope por conexión en `poolConfig` para todas las consultas (comprobar que el pooler de Neon lo acepta).
- [ ] **Texto del usuario en los logs vía `DrizzleQueryError`** (revisión de N4): `searchNotes` envuelve su consulta y loguea solo `describeError`, pero otras lecturas de páginas que pasan texto del usuario a una consulta (filtros, búsquedas fuera de `ownerAction`) dejan subir el error con sus parámetros al log de Next. Revisarlas y envolverlas igual.

### `weekly-review` → backlog consolidado (W1–W4, cierre)

Para decidir con el owner o tomar entre módulos. Detalle y decisiones en `docs/HANDOFF.md` → «Cómo funciona weekly-review».

- [ ] **Borrar la fila de prueba de producción** (`weekly_reviews`, semana 2026-09-28, nota «[QA] prueba del Checkpoint, se puede ignorar»): la revisión no tiene borrado en v1; script de datos con respaldo previo y confirmación del owner.
- [ ] **Ver la tarjeta de invitación en un navegador real** (domingo 18:00 a lunes 23:59, Lima): el Checkpoint cayó en martes y la tarjeta se probó solo con reloj fijo en pruebas.
- [ ] **Recorrer el ritual con datos reales** (hábitos, tareas abiertas, metas y proyectos) y en el iPhone: la base de producción estaba vacía; los pasos se vieron en sus estados vacíos.
- [ ] **«Dejar» no guarda nada:** solo saca la tarea del lote mientras la pantalla está abierta (decisión autónoma de W2).
- [ ] **Tareas hechas en «Semanas anteriores»:** no se muestran (exigiría un lote nuevo en `tasks`); tampoco finanzas en la revisión (fuera de v1).
- [ ] **El objetivo semanal no se puede borrar desde la revisión** (se hace en `/goals`).
- [ ] **Registro de pruebas:** la tarjeta usa un reloj de E2E (`bo_e2e_invite`); ninguna spec lo ejercita todavía.

### `goals` → backlog consolidado (G1–G4, cierre)

Para decidir con el owner o tomar entre módulos. Detalle y decisiones en `docs/HANDOFF.md` → «Cómo funciona goals».

- [ ] **Plural en «Para llegar: ~1 días por semana»** (visto en producción en el Checkpoint): el copy de «siguiente paso» no pone singular con 1 (`goals-copy.ts`).
- [ ] **Filtro por área en `/goals`:** está en las pantallas de `SPEC-goals` y no entró en G1–G4.
- [ ] **Ritmo de una meta manual pasada al próximo periodo:** compara el total contra lo esperado del periodo nuevo (decisión autónoma de G4); medir solo con las entradas del periodo exige llevar la fecha de cada entrada al `GoalItem`.
- [ ] **Sin recorrer en producción:** la sección «Metas» de la página de un proyecto, las metas de proyecto, y el teclado/foco en el iPhone (el Checkpoint cubrió hábito y cantidad).
- [ ] **Pruebas de foco de `reminders` intermitentes en CI** (`reminders-telegram-section` el 2026-10-12 y `reminders-channel-section` el 2026-10-13, ambas `toHaveFocus` y pasan al reintentar): buscar la causa en vez de reintentar.
- [ ] **El job de unitarias no es determinista de noche:** las E2E de fechas fallan si la corrida cruza 00:00 Lima (05:00 UTC); fijar un reloj en `projects`, `today-projects` y `task-views`.

### `reminders` → backlog consolidado (R1–R5, cierre R6)

Para decidir con el owner o tomar entre módulos. El detalle de cada ítem está en la sección de su corte de `docs/HANDOFF.md` → "Cómo funciona reminders".

**Minutos de CI y frecuencia del tick (antes de volver a privado, ~2026-11-01)**
- [x] **Tick a cada 30 min y solo 06:00–23:30 Lima (2026-10-12, OK del owner):** `reminders-tick.yml` pasó de `*/15` a `0,30 11-23` y `0,30 0-4` (UTC); ~1 100 min/mes frente a ~2 900. La hora de un hábito tiene ahora precisión de 30 min; la ventana de gracia de 2 h sigue alcanzando; el cron diario de Vercel no cambia.

**Ajustes → Avisos**
- [ ] **Layout shift de la sección Telegram** (revisión de R5): la sección cambia de alto entre estados (sin configurar con su lista de problemas, enlace con pasos y «Generar otro enlace», conectado, mensajes de estado y error) y empuja «Avisos del día» bajo el dedo. Reservar alto o fijar el orden de las secciones.
- [ ] E2E y axe del estado **«bloqueado»** (403) de Ajustes.
- [ ] E2E/axe con «Guardado.» y con la alerta de error visibles en «Avisos del día»; revisar el solape de textos a 320 px (ayudas largas junto al interruptor); rollback de un guardado fallido en un navegador real (hoy solo en componente).
- [ ] Extraer los textos incrustados de `telegram-section.tsx` a `reminders-copy.ts`.
- [ ] Quitar un dispositivo de push que no sea el actual desde Ajustes (hoy un teléfono perdido solo se revoca cuando el servicio de push responde 404/410); «Enviar una prueba» para comprobar el push sin esperar al tick.

**Hábitos con hora y franja (R4)**
- [ ] **Enter en «Identidad» y «Señal»** (campos de «Más detalles» del formulario de hábito): no se probó si envían; en «Nombre» sí funciona.
- [ ] **Cambiar la hora de un hábito después de reclamar el día no re-notifica:** la clave `habit:<id>:<día>` no incluye la hora; si el aviso ya salió (o quedó `skipped` por ventana cerrada), mover la hora no vuelve a avisar ese día. Decidir con el owner si debe (clave con la hora).
- [ ] Captura de los pads agrupados por franja y del formulario con «Hora del aviso» y «Franja» abierto.
- [ ] Un hábito «a evitar» con hora (imposible por el `CHECK`) no muestra error en un campo visible: el `CHECK` es el último muro.
- [ ] Prueba de Enter con IME (composición) en «Nombre».
- [ ] Borrador de la hora al volver de «A evitar» a «A cumplir» (hoy se conserva; no se envía mientras está en «A evitar»).
- [ ] Un solo mensaje para varios hábitos a la misma hora: agruparlos en el motor (p. ej. `coversKeys`), no en la fuente.

**Avisos de la app (R2)**
- [ ] Aserción de integración de un pago de hace 61 días (borde de la ventana de pendientes de 60 días).
- [ ] Longitud máxima de los textos (Telegram 4096) y nombres con `\n` en hábitos o pagos dentro del resumen y los avisos.
- [ ] Cachear `briefingFacts` por tick cuando el canal sea «Ambos» (hoy el resumen se arma una vez por canal).
- [ ] Fila `skipped` inconsistente de pagos vencidos tras cambiar la hora del resumen (la ventana cerrada deja fila o no según cuándo se cambie).
- [ ] Documentado, sin cambio: una tarea añadida después de un resumen vacío ya reclamado no lo rehace.

**Bot (R3)**
- [ ] Probar `/hoy` con las fuentes reales registradas (hoy, con fuentes de juguete en integración).
- [ ] Comparar campos (no `updated_at`) si el owner quiere que «Deshacer» siga valiendo tras una edición sin cambios reales.
- [ ] Quitar el botón «Deshacer» del mensaje tras usarlo (`editMessageReplyMarkup`; hoy el segundo toque responde «Ya no estaba en la app»).
- [ ] `Promise.all` de dos `issueLinkCode` y de dos entregas del mismo `update_id`; cliente de Telegram con respuesta no JSON (502 HTML).

**Motor y pruebas (R1)**
- [ ] Registrar «sin configurar» una sola vez por instancia (hoy se registra en cada tick sin secreto).
- [ ] Integración extra: 403 con `both`, `build_failed` con tope de 3 y `messageId` no finito.
- [ ] Riesgo de timeout de la prueba de ESLint dentro de Vitest (`module-boundaries-rule`).
- [ ] El workflow del tick sale con `exit 0` si falta `REMINDERS_CRON_SECRET`: el paso de verificación (`gh workflow run reminders-tick.yml --ref main` → HTTP 200) está en la guía, paso 6.

Deuda y tareas técnicas que cruzan módulos. Se toman cuando haya espacio entre módulos o cuando algo las vuelva urgentes.

- [ ] **LCP con datos reales:** medir el LCP con datos reales (Vercel Speed Insights o Lighthouse con *throttling* real de DevTools) en vez del Lighthouse simulado. Si supera 2,5 s, autoalojar las fuentes recortadas (prototipo: ~0,15 s). Ver "Rendimiento de `/login` (LCP)" en `docs/HANDOFF.md` (cómo medir, hallazgos y siguientes palancas). Origen: criterio de Calidad de `SPEC-core.md`, aceptado por el owner el 2026-10-01.
- [x] **Postgres de pruebas en 18:** CI (`ci.yml`, `update-screenshots.yml` y `backup.yml` con `target=ci-service`) usa `postgres:18.6` fijado por digest, y en local Docker se reemplazó por Postgres 18 nativo (`embedded-postgres`, `pnpm db:test:start`; ver "Pruebas E2E" en `docs/HANDOFF.md`). Hecho en `chore/no-docker-test-db`.
- [ ] **Observabilidad de errores de cliente** (de C8): un error de un componente cliente no tiene `digest` ni llega al registro del servidor; hoy la página no muestra código y nadie se entera. Definir cómo reportarlos (p. ej. un endpoint propio que registre una línea sin el mensaje).
- [x] **E2E inestable** (de C8): estabilizar la E2E de C6 `e2e/areas-order.spec.ts:329` (⌘Z deshace, escritorio). Era un error real de la app: el aviso registraba Esc y ⌘Z en un `useEffect`, que corre en una tarea posterior a la que lo pinta; una tecla apretada en ese hueco (el aviso ya en pantalla) se perdía. Ahora es un `useLayoutEffect`, con una prueba unitaria que aprieta la tecla en ese hueco. Hecho en `fix/flaky-areas-order-undo`.
- [ ] **Minutos de CI y E2E lento: plan en 4 pasos** (acordado con el owner, 2026-10-08). Origen: el job `e2e` (20 min) se cortó por timeout en `main` tres veces el 2026-10-08 y el `deploy` salió igual (`!cancelled()` no ve un job `cancelled` por timeout). Los runs sanos del E2E tardan 14–19 min (mediana del job 17,3 min; casi todo es `pnpm test:e2e`, 15,8 min). El plan gratuito da 2.000 min/mes a repos privados (se agotaron en dos días el 2026-10-02) y los runners tienen 2 vCPU. Línea base y cómo leer el resumen de tiempos: `docs/HANDOFF.md`, «CI: E2E y el gate del deploy».
  - [x] **Paso 1 (`chore/ci-deploy-gate`): gate del deploy y medición.** `deploy` y `smoke` exigen `success` exacto de sus `needs`; `timeout-minutes` del E2E de 20 a 30 (colchón mientras se aplica este plan; también en `update-screenshots.yml`); reporter `json` + `scripts/e2e-timing-summary.mjs` (resumen de tiempos en el job y artefacto `playwright-results`); línea base histórica en HANDOFF.
  - [x] **Paso 2 (`chore/ci-mobile-responsive`): `@responsive`.** `mobile` corre solo los 103 tests etiquetados `@responsive` (de solo celular, con capturas o de navegación/presentación que cambian con el ancho); `desktop` sigue con los 376. Lint `tests/lint/e2e-responsive-tag.test.ts`; regla en HANDOFF («E2E: qué corre en `mobile`»). **Build compartido: descartado** (ahorraba ~0,6 min, medido en el paso 1). Pendiente: confirmar el reloj con el resumen de tiempos del primer run en `main` (objetivo: bajar de ~17 min con margen; estimación ~12 min).
  - [x] **Paso 3 (`chore/ci-affected-specs`): menos CI por PR.** Job `changes` + `scripts/e2e-affected.mjs`: PRs solo de documentación se saltan E2E e integración (el `skipped` por `if` cuenta como check cumplido; sin `paths-ignore`); PRs de código corren solo las specs afectadas (mapa `SPEC_MODULES` + cierre de imports entre módulos; cualquier código compartido, config o desconocido = suite completa); `main` y `workflow_dispatch` siempre completos. **Shards: medidos (estimación sobre un run real), no adoptados** (+15 % de minutos con 2 shards). Detalle, plan de prueba y lo no verificable sin un push real: `docs/HANDOFF.md`, «CI: qué corre en cada PR». Pendiente tras el merge: probar con un PR de solo docs y uno de un módulo.
  - [x] **Paso 4 (`chore/ci-affected-specs`): regla y presupuesto.** `scripts/e2e-timing-summary.mjs` emite `::warning::` cuando el reloj de Playwright pasa de 12 min (`E2E_BUDGET_MINUTES`; nunca falla el job) y el resumen muestra el presupuesto; la regla «máximo un spec E2E nuevo por corte» está en `CLAUDE.md` y en HANDOFF.
- [x] **Pruebas unitarias intermitentes:** `project-dependencies` y `project-detail` comprobaban la vuelta atrás optimista justo después del aviso (que puede llegar antes); ahora esperan con `waitFor`. Hecho en `fix/flaky-rollback-tests`.
- [ ] **Hitos en proyectos cerrados** (del Checkpoint final de `tasks`): en un proyecto Terminado o Cancelado la sección Tareas no deja agregar, pero Hitos sí deja crear y reordenar. Decidir con el owner si se bloquea también.
- [ ] **"Archivados" más liviano** (de H5): la sección en "Semana" lee cada hábito archivado como `HabitItem` (con todos sus registros marcados para las rachas) aunque solo muestra nombre, área y "Reactivar". Con muchos archivados, una consulta propia (id, nombre, área).
- [ ] **Navegación definitiva de Tareas** (T6): espera el diseño del owner en Claude Design; hoy es provisional (atajo 3, barra inferior después de la tecla de captura).
- [ ] **Navegación definitiva de Hábitos** (H6): espera el diseño del owner en Claude Design, como la de Tareas; hoy es la provisional de H1 (atajo 4, la celda después de la tecla de captura en la barra inferior, Tareas en "Más").
- [ ] **Archivados de hábitos** (de H5): la lista lee cada hábito archivado completo, con su historial; si crecen, una consulta más liviana.
- [ ] **`DayCell` en Claude Design** (de H5): los estados "pasado sin cumplir", "parcial" y "no cuenta" del calendario de hábitos viven en `overrides.css` (`PENDING UPSTREAM`); aplicarlos en Claude Design y vaciar el override.
- [ ] **Calendario de hábitos a 320 px** (de H5): cada día mide ~39 px (cumple WCAG AA, no los 44 px del principio 14). Revisarlo con el diseño.
- [ ] **Hook único de pads de hábitos** (de D1): que `habits` exporte `useHabitPadsLog` (o un componente cliente que dibuje la grilla de pads con su registro) y `today` deje de importar `habit-list-optimistic`, `habits-copy` y `useHabitsScreen`, como `tasks` hizo en D2 con `taskCompletion` y `TaskTodayRow`.
- [ ] **Áreas y la portada** (de D2): renombrar, cambiar el color o archivar un área (`core`) no revalida `/`; las tareas (y los hábitos) de la portada muestran el área vieja hasta la siguiente lectura. `core` no puede importar a `today`: que `core` revalide `/` directamente al cambiar un área.
- [x] **Confeti en hitos de racha** (de H4): hecho en `celebration-milestones` (corte `polish`).
- [ ] **Clic perdido tras eliminar** (del Checkpoint final de `today`, 2026-10-03): justo después de eliminar una tarea o un hábito (aviso con "Deshacer" en pantalla), el primer clic en la página no hace nada y el segundo sí. Pasa en Tareas y en Hábitos, y también tras cerrar la hoja de captura en Finanzas (visto el 2026-10-05). Reproducir con una E2E y corregir (¿foco o capa del visor de avisos?).
- [ ] **Grilla de hábitos que salta en el iPhone** (de D4): al cumplirse un hábito de cantidad su tarjeta crece y "Día completo" aparece arriba y empuja la grilla bajo el dedo. Si molesta en el uso diario: reservar alto o no empujar en vivo (opciones en HANDOFF → D4).
- [ ] **E2E intermitente "Hito"** (`e2e/task-views.spec.ts`, escritorio; visto en local durante D4): tras elegir "Sin hito", `milestoneId` no vuelve a `null` en 5 s en corridas conjuntas. Estabilizar.
- [ ] **Datos de demo que envejecen:** las fechas se calculan el día en que se cargan (2026-10-03). Para refrescarlas: `pnpm db:demo:remove` y `pnpm db:demo` (ver HANDOFF → "Datos de demo"). Quitarlos antes de usar la app con datos reales.
- [ ] **Texto perdido al cambiar "Tarea · Gasto"** (de F1): cambiar de tipo en la hoja de captura monta la otra hoja y se pierde lo ya escrito. Conservarlo (o no desmontar la hoja).
- [ ] **`Key` con `aria-disabled` en Claude Design** (de F4): el estilo de una tecla en espera vive en `overrides.css` (`PENDING UPSTREAM`); aplicarlo en Claude Design y vaciar el override.
- [ ] **Moneda de los recurrentes importados** (de F5): ChatGPT, DevTalles y Claude se pagan con un medio en USD pero entraron en PEN; el owner los corrige en la app si son en dólares.
- [ ] **Flakes vistos durante `finance`:** `e2e/habits.spec.ts:97` (timeout de 30 s una vez en CI, PR #79) y `tests/app/project-notes-links.test.tsx` ("a refused reorder goes back", falló una vez en la suite completa). Vigilar; estabilizar si se repiten.

### Del benchmark rimu (2026-10-06, menor prioridad; detalle en `docs/benchmark-rimu.html` §7)

- [ ] **`ics-feed` — Calendario ICS de solo lectura (6, S):** ruta `/calendar/<token>.ics` con token revocable desde Ajustes; tareas con fecha, vencimientos de proyectos y pagos pendientes como eventos de día completo; **sin montos** (decisión del owner, 2026-10-06), solo nombre y fecha; se suscribe desde Calendario de iOS.
- [ ] **`task-checklist` — Checklist dentro de la tarea (4,5, M):** las listas `- [ ]` de las notas Markdown de la tarea se vuelven interactivas en el detalle (toggle por índice, rechazado si el texto cambió) y la fila en Hoy muestra "2 de 6". El renderizador de `src/lib/markdown/` gana casillas que `projects` y `notes` reutilizan.
- [ ] **`habit-heatmap-year` — Vista anual por hábito (3, M):** 26 semanas de `DayCell` pequeñas bajo el calendario del detalle, con "Llevas 118 días hechos desde abril"; `role="img"` con resumen; sin porcentajes ni vista de todos los hábitos a la vez.
- [ ] **`budget-caps` — Tope mensual por categoría (4,5, M):** era el módulo `budget`; reducido a una columna aditiva `monthly_cap_cents` en `finance_categories` y una marca en la barra del resumen ("S/ 600 de S/ 670"; pasado el tope, color de señal, nunca rojo). Se toma como corte de `finance` cuando haya espacio.
- **Descartados con el owner (2026-10-06):** tarjetas con cierre y vencimiento (paga mixto y no necesita separar la factura), importación de extractos CSV (se apuesta a la captura rápida; se retoma si en dos meses los gastos sueltos no se sostienen), tipo de cambio automático, ingresos/patrimonio, PDF, Google Calendar bidireccional, Kanban/Eisenhower/Gantt, grafo de notas.
- [ ] **E2E que cruza la medianoche de Lima** (2026-10-07): el run de `main` del merge de `installments` falló en `e2e/projects.spec.ts:61` ("Vence hoy") y en la captura de proyectos oscuros a las 00:01 hora de Lima; el run siguiente pasó. Fijar el reloj en esos specs (o evitar fechas relativas a "hoy" cerca de la medianoche) si se repite.
- [x] **CI más barato antes de volver a privado (~2026-11-01):** hecho con los pasos 3 y 4 del plan de «Minutos de CI y E2E lento» (specs afectados en PR, docs sin E2E ni integración, presupuesto). Queda aparte el tick de 15 min de `reminders` (arriba). Ver también la regla del gate local liviano en `CLAUDE.md`.

### Idea del owner (2026-10-24)

- [ ] **`api` — API de escritura con token y luego MCP:** cargar datos sin pasar por el navegador (al configurar «Mi hogar» se cargaron ~50 elementos clic a clic con Claude in Chrome). Token personal revocable desde Ajustes (guardado como hash, con alcances como `household:write`), endpoints que llaman a las mismas funciones de dominio que las Server Actions (Zod, locks, borrado lógico), lote en una transacción con ids idempotentes, orden de entrada de los webhooks (secreto, tamaño, JSON, forma), límite de peticiones y registro de escrituras. Después, un servidor MCP delgado encima (`add_cleaning`, `add_products`, `list_today`…). Necesita spec propia y revisión de seguridad por corte; sin prioridad asignada.
