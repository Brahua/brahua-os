# Mapa de capacidades: brahua-os

> Estado: **APROBADO** (2026-09-29)
> Índice de módulos del proyecto. Cada módulo tendrá su propio `SPEC-<id>.md` (ids en inglés; renombrados el 2026-09-29 antes de escribir código), que se escribe recién cuando le toque en el orden de construcción.

## Visión

brahua-os es mi "segundo cerebro" personal: una sola app (web responsive + PWA) para organizar hábitos, tareas y proyectos, finanzas, metas y notas. Reemplaza al Second Brain de Notion y crece por módulos según lo vaya necesitando.

## Supuestos

1. **Un solo usuario (yo).** Hay login para proteger los datos, pero no hay modelo multi-usuario, ni roles, ni datos compartidos.
2. **Stack:** Next.js (App Router) + TypeScript + Postgres gestionado (Neon vía Vercel Marketplace), con despliegue en Vercel.
3. **Idioma:** interfaz, specs y documentación en español. **Todo el código va en inglés** (identificadores, archivos, rutas, tablas, comentarios, ids de módulo y commits).
4. **Zona horaria y moneda:** `America/Lima` y **PEN**. Algunos pagos están en **USD**, así que los montos guardan su moneda.
5. **Migración única desde Notion** por módulo, con un script de importación que forma parte de la spec de cada módulo. Después, Notion queda solo como archivo.
6. **Mobile-first:** registrar un hábito o un gasto desde el celular debe tomar menos de 10 segundos. En Notion, el costo de registrar es la causa principal de abandono.
7. **Fuera del MVP:** colaboración, app nativa, IA y sincronización bidireccional con Notion. Se agregan como módulos futuros si hacen falta.

## Qué aprendimos de tu Notion

| Hallazgo | Implicación para brahua-os |
|---|---|
| Lo único vivo son los **Gastos recurrentes**. Hábitos, tareas y gastos diarios se abandonaron entre 2025 y 2026. | La prioridad es la **fricción de registro**: acciones de un toque y una vista "Hoy". |
| Los hábitos son **columnas** (un checkbox por hábito). | Los hábitos pasan a ser **filas** con registros, lo que permite rachas, cuotas semanales ("5/6", "2/3") y la meta de "90 días seguidos". |
| Hay 4 sistemas de hábitos, 4 de gastos y 3 de ejercicio duplicados. | **Una sola fuente de verdad** por entidad. Las "áreas de vida" son una clasificación transversal, no silos. |
| El estado Pagado/Pendiente se reinicia a mano y el vencimiento es un número suelto. | **Recurrencia real**: cada ciclo genera su ocurrencia, con avisos de vencimiento. |
| Las vacunas y desparasitaciones de las mascotas son texto ("mes"). | Se guardan **fechas reales** y a partir de ellas se generan recordatorios. |
| Las metas anuales, trimestrales y semanales no están conectadas ni tienen revisión. | Las metas se **enlazan** a hábitos y proyectos, con un ritual de revisión semanal. |
| Tareas del hogar, del trabajo y personales están mezcladas en una sola BD. | Tareas con **área de vida** y **proyecto**, y una bandeja de entrada para capturar rápido. |

## Módulos

| Id | Responsabilidad | Depende de |
|---|---|---|
| `design-system` | Tokens (color, tipografía, espaciado, radios, sombras, movimiento), componentes base accesibles, guía viva en `/design` y sincronización con Claude Design. Incluye el andamiaje de la app (Next.js + Tailwind). | — |
| `core` | Shell de la app, autenticación (1 usuario), PWA instalable, navegación, **áreas de vida**, convenciones para los módulos. | design-system |
| `habits` | Hábitos como entidades (a cumplir y a evitar), registro diario de un toque, sí/no o cantidad (también varias veces al día), frecuencias (diaria, X por semana, días fijos), rachas con pausas, cumplimiento semanal. Sin importación ([`SPEC-habits.md`](SPEC-habits.md)). | core |
| `projects` | Proyectos con estado (idea / activo / pausado / terminado), área de vida, objetivo, fechas, notas y enlaces; progreso calculado a partir de sus tareas. | core |
| `tasks` | Tareas sueltas o dentro de un proyecto, bandeja de entrada, prioridad, fecha límite, recurrencia, área de vida, importación de Tareas del Hogar. | core, projects |
| `today` | Tablero diario: hábitos de hoy, tareas que vencen, proyectos que vencen o están bloqueados y lo que cada módulo exponga como "resumen de hoy". | core, habits, tasks, projects |
| `reminders` | Motor genérico de avisos al que los módulos le programan recordatorios. Canales: **push web** de la PWA (service worker, diferido desde `core`) y un **bot de Telegram** (avisos y captura por texto fuera de la app), con selector de canal ([`SPEC-reminders.md`](SPEC-reminders.md)). Se dispara con un workflow de GitHub Actions cada 30 min (06:00–23:30 Lima). Decisión del owner, 2026-10-06 (benchmark rimu). **Estado (2026-10-12): cerrado** (R1–R6 en producción; guía de puesta en marcha en [`docs/reminders-setup.md`](docs/reminders-setup.md)). | core |
| `finance` | Gastos, **pagos recurrentes** con ciclos y vencimientos, categorías, medios de pago, PEN/USD, resumen mensual, importación de Gastos. **Extensión `finance-email` (cerrada 2026-10-14):** sugerencias de gasto desde los correos de BCP, BBVA y Yape, con reconocimiento de pagos recurrentes ([`SPEC-finance-email.md`](SPEC-finance-email.md)). **Extensiones `finance-motion` y `finance-gastos` (cerradas 2026-10-15):** rediseño con movimiento y tres secciones (Resumen · Gastos · Recurrentes), color por categoría, gráfico de ritmo, «Por pagar» en Gastos, filtros, orden y paginación ([`SPEC-finance-motion.md`](SPEC-finance-motion.md), [`SPEC-finance-gastos.md`](SPEC-finance-gastos.md)). | core (avisos con `reminders` después) |
| `goals` | Metas anuales y trimestrales y objetivo semanal, enlazadas a hábitos, proyectos y cantidades manuales (libros, km), con ritmo como siguiente paso (nunca "atrasada"). Sin metas de dinero en v1 (decisión del owner, 2026-10-06). Spec: [`SPEC-goals.md`](SPEC-goals.md). **Estado (2026-10-13): cerrado** (G1–G4 en producción). | habits, projects |
| `weekly-review` | Ritual guiado para cerrar la semana (hábitos cumplidos, tareas, avance de proyectos y metas) y planear la siguiente con un objetivo semanal. Spec: [`SPEC-weekly-review.md`](SPEC-weekly-review.md). **Estado (2026-10-14): cerrado** (W1–W4 en producción). | habits, tasks, projects, goals |
| `household` | Hogar, con la idea del «Hogar» de Notion (limpieza semanal, productos y lista de compras, recetas). Spec: [`SPEC-household.md`](SPEC-household.md). **Estado (2026-10-14): cerrado** (H1–H4 en producción; importar las limpiezas de Notion queda a pedido del owner). Alcance: limpieza como tareas recurrentes de `tasks`, lista de compras por categoría y recetario con enlace. **Id `household`, no `home`:** `home` ya es el id del manifiesto de «Hoy» (`todayModule`). Mascotas sigue fuera de alcance (app aparte); las Tareas del Hogar ya se importan a `tasks`. Entró al mapa el 2026-10-14 por decisión del owner. | core, tasks |
| `health` | Entreno: catálogo de ejercicios en español, rutinas (plantillas), sesiones por series (peso y repeticiones) con descanso, récords derivados y el hábito enlazado; tarjeta en Hoy y cifra en la revisión semanal. Entró al mapa desde "Más adelante" el 2026-10-06; sueño, alimentación y terapia quedan para después. Spec: [`SPEC-health.md`](SPEC-health.md). **Estado (2026-11-05): cerrado** (E1–E5 en producción; la carga de las rutinas reales queda con el owner. La otra app del owner es de rehabilitación, no de ejercicio: el entrenamiento vive aquí; openGym evaluado y descartado como base). | core, habits |
| `agents` | Servidor **MCP** con login OAuth para los agentes de IA del owner (`brahua-agents`): leen proyectos, tareas, metas, aprendizaje, notas, hábitos, salud y hogar (**finanzas no**), crean tareas en **Linear** (no en brahua-os) y dejan **propuestas** que el owner aprueba en `/agents`, en Hoy y con un aviso. Guarda el estado de cada agente (base de la futura oficina virtual). Spec: [`SPEC-agents.md`](SPEC-agents.md). **Estado: cerrado el 2026-12-21** (A1–A6, #190–#202; plan y tareas en `tasks/archive/agents-*.md`). Entró al mapa por decisión del owner el 2026-12-20. | core, tasks, reminders (lee de projects, goals, learning, notes, habits, health, household) |
| `learning` | Cursos, certificaciones y rutas de estudio (p. ej. AWS, Platzi, Career Roadmap) con avance, sesiones de estudio con cronómetro y enlace a proyectos (y por ellos a metas). Alimenta `today` y `weekly-review`. Spec: [`SPEC-learning.md`](SPEC-learning.md). **Estado (2026-11-02): cerrado** (L1–L4 en producción; la carga de los frentes reales queda con el owner). | core, projects |
| `notes` | Daily log / journaling y notas de conocimiento con búsqueda, `[[enlaces]]` a entidades y "línea → tarea". Es la parte de "segundo cerebro" propiamente dicha. Spec: [`SPEC-notes.md`](SPEC-notes.md). **Estado (2026-11-03): cerrado** (N1–N5 en producción). | core |

**Fuera de alcance:** mascotas (se construye como una app aparte).

## Más adelante

Ideas guardadas sin spec; se agregan al mapa cuando las pidas:

| Id | Idea |
|---|---|
| `library` | Libros, artículos y videos para leer o ver después. |
| `relationships` | Cumpleaños, fechas importantes y recordatorio de contactar a familia y amigos. |
| `travel` | Planes, itinerarios y presupuesto de viaje. |
| `budget` | Tope mensual por categoría frente a gasto real. Reducido a una columna y una marca en el resumen; se hace como corte de `finance` (backlog, 2026-10-06). |
| `ai-assistant` | Asistente que consulta y resume tus datos de brahua-os. El canal de chat (Telegram) ya existe desde `reminders`; aquí entrarían lenguaje natural más allá de fechas y montos, y audio → texto. |

## Orden de construcción

```
design-system → core → projects → tasks, habits → today → finance → polish → reminders → goals → weekly-review → household → learning → notes → health → agents
```

- `polish` no es un módulo: es un corte corto de mejoras a módulos cerrados (`tasks/todo.md` → "Corte `polish`") que salió del benchmark de rimu (`docs/benchmark-rimu.html`); dos de sus ítems son prerequisito de `reminders`. Decisión del owner, 2026-10-06.
- `household` entra después de `weekly-review` y antes de `health` (decisión del owner, 2026-10-14): es la idea del «Hogar» de su Notion. Su spec se aprobó el 2026-10-14.
- **Nuevo orden (decisión del owner, 2026-10-29):** después de `household` siguen `learning` y `notes`; `health` pasa al final porque el owner está desarrollando la salud (igual que mascotas) en otra app. Su fila se conserva; se revisa si sigue teniendo sentido cuando le toque. **Revisado el 2026-11-04:** sigue; la otra app es de rehabilitación, así que el entrenamiento se construye aquí.
- Antes (2026-10-06), `health` iba después de `weekly-review` y antes que `learning`: se usa varias veces por semana con las manos ocupadas; un curso se toca de forma esporádica.

- El **MVP usable** llega al terminar `today`: ya puedo gestionar proyectos y registrar tareas y hábitos desde el celular a diario.
- `finance` va antes que `goals` porque es lo único que hoy usas activamente en Notion y te permitiría dejarlo antes.
- `finance` va antes que `reminders` (decisión del owner, 2026-10-05): sus vencimientos se ven en la app y en `today`; los avisos push/email llegan con `reminders`. `finance` quedó cerrado el 2026-10-06.
- `reminders` quedó construido el 2026-10-09 (R1–R5 en `main`, cierre R6 en documentación); queda el Checkpoint final con el owner antes de pasar a `goals` (`tasks/todo.md` → R6.2b).
- `today` se amplía en cada módulo nuevo: el módulo proveedor define su "resumen de hoy" y `today` lo consume.
