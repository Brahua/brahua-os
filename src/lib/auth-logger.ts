// Better Auth's default logger prints the errors it catches whole. When the database fails, that
// is Drizzle's "Failed query: … params: …", and the params of a session lookup are the session
// token: an outage wrote the owner's token to Vercel Logs (Neon quota incident, November 2026).
// This logger keeps Better Auth's own text and replaces every error with `describeError`.
import { describeError } from "./describe-error";

type Level = "debug" | "info" | "warn" | "error";

/** Better Auth's default level: debug and info are dropped. */
const LOGGED: ReadonlySet<Level> = new Set(["warn", "error"]);
const MAX_MESSAGE_LENGTH = 200;

/** Better Auth's text, cut before anything that can carry values (a query and its params). */
export function safeAuthMessage(message: unknown): string | undefined {
  if (typeof message === "number") return String(message);
  if (typeof message !== "string") return undefined;
  const cut = message.search(/failed query|params:|\$\d/i);
  const text = (cut === -1 ? message : message.slice(0, cut)).trim();
  return text.slice(0, MAX_MESSAGE_LENGTH) || undefined;
}

/** One JSON line per log, with the error's name and SQLSTATE only, never its message. */
export function formatAuthLog(level: Level, message: unknown, args: unknown[]): string {
  const errors = [message, ...args]
    .filter((value) => value instanceof Error)
    .map((error) => describeError(error));
  return JSON.stringify({
    level,
    event: "better_auth",
    message: safeAuthMessage(message),
    ...(errors.length > 0 ? { errors } : {}),
  });
}

/** `logger` for `betterAuth()`. */
export const authLogger = {
  level: "warn" as const,
  log(level: Level, message: unknown, ...args: unknown[]) {
    if (!LOGGED.has(level)) return;
    const line = formatAuthLog(level, message, args);
    if (level === "error") console.error(line);
    else console.warn(line);
  },
};
