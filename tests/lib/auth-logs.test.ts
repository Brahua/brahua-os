// A failed session lookup must not put the session token in the logs: Drizzle's error message is
// "Failed query: … params: <token>", and during the Neon quota incident (November 2026) Better
// Auth's default logger and Next printed it whole to Vercel Logs.
import { createHmac } from "node:crypto";
import { afterEach, describe, expect, test, vi } from "vitest";
import { APIError } from "better-auth/api";
import { createAuth, OwnerSessionError, verifyOwnerSession, type Auth } from "@/lib/auth";
import { authLogger, formatAuthLog, safeAuthMessage } from "@/lib/auth-logger";
import type { AuthEnv } from "@/lib/auth-env";
import type { Database } from "@/lib/db";

const TOKEN = "s3ss10n-t0k3n-ABCDEFGHIJKLMNOP";

/** The shape of Drizzle's DrizzleQueryError over a Neon quota error. */
function failedQuery() {
  const cause = Object.assign(new Error("Your account or project has exceeded the quota"), {
    code: "53000",
  });
  class DrizzleQueryError extends Error {}
  return new DrizzleQueryError(
    `Failed query: select "id", "token" from "auth_sessions" where "auth_sessions"."token" = $1\nparams: ${TOKEN}`,
    { cause },
  );
}

const logged = (spy: { mock: { calls: unknown[][] } }) =>
  spy.mock.calls.map((call) => call.map(String).join(" ")).join("\n");

afterEach(() => vi.restoreAllMocks());

describe("auth logger", () => {
  test("an error is logged by name and SQLSTATE, never by its message", () => {
    const line = formatAuthLog("error", "", [failedQuery()]);
    expect(line).not.toContain(TOKEN);
    expect(line).not.toContain("auth_sessions");
    expect(JSON.parse(line)).toMatchObject({
      level: "error",
      event: "better_auth",
      errors: [{ error: "DrizzleQueryError", cause: { code: "53000" } }],
    });
  });

  test("Better Auth's own text stays; a query in it is cut", () => {
    expect(safeAuthMessage("Failed to create session")).toBe("Failed to create session");
    expect(safeAuthMessage(`Failed query: select … params: ${TOKEN}`)).toBeUndefined();
    expect(safeAuthMessage(`relation missing: select $1 params: ${TOKEN}`)).toBe(
      "relation missing: select",
    );
    expect(safeAuthMessage(failedQuery())).toBeUndefined();
  });

  test("the logger prints one safe line for warn and error, and drops debug and info", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const info = vi.spyOn(console, "log").mockImplementation(() => {});
    const thrown = failedQuery();
    authLogger.log("error", thrown.name, thrown);
    authLogger.log("warn", `Failed query: … params: ${TOKEN}`);
    authLogger.log("info", "ignored");
    authLogger.log("debug", "ignored");
    expect(error).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(info).not.toHaveBeenCalled();
    expect(logged(error) + logged(warn)).not.toContain(TOKEN);
    // Positive control: the raw error does carry the token.
    expect(thrown.message).toContain(TOKEN);
  });
});

describe("Better Auth wiring", () => {
  const env = {
    baseURL: "https://os.example.test",
    secret: "x".repeat(32),
    trustedOrigins: ["https://os.example.test"],
    ownerEmail: "owner@example.test",
    secureCookies: true,
    passkey: { rpID: "os.example.test", rpName: "brahua-os", origin: "https://os.example.test" },
  } as unknown as AuthEnv;

  test("the instance uses the safe logger and logs endpoint failures safely", () => {
    const auth = createAuth({} as Database, env);
    expect(auth.options.logger).toBe(authLogger);
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const onError = auth.options.onAPIError?.onError;
    onError?.(failedQuery());
    onError?.(new APIError("UNAUTHORIZED", { message: "Invalid email or password" }));
    expect(error).toHaveBeenCalledTimes(1);
    expect(logged(error)).not.toContain(TOKEN);
    expect(logged(error)).toContain("53000");
  });
});

describe("verifyOwnerSession", () => {
  test("a failed lookup throws an error without the query, and logs a safe line", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const auth = {
      api: { getSession: vi.fn().mockRejectedValue(failedQuery()) },
    } as unknown as Auth;
    const thrown = await verifyOwnerSession(auth, new Headers(), "owner@example.test").catch(
      (e: unknown) => e,
    );
    expect(thrown).toBeInstanceOf(OwnerSessionError);
    expect((thrown as Error).cause).toBeUndefined();
    expect(String((thrown as Error).message)).not.toContain(TOKEN);
    expect(logged(error)).not.toContain(TOKEN);
    expect(logged(error)).toContain("owner_session_failed");
    expect(logged(error)).toContain("53000");
  });

  test("a session that resolves is still returned (positive control)", async () => {
    const session = { user: { email: "owner@example.test" }, session: {} };
    const auth = { api: { getSession: vi.fn().mockResolvedValue(session) } } as unknown as Auth;
    await expect(verifyOwnerSession(auth, new Headers(), "owner@example.test")).resolves.toBe(
      session,
    );
  });
});

describe("a real Better Auth instance over a database that fails", () => {
  // Every query the adapter builds rejects with the Drizzle error that carries the token.
  function failingDb(): Database {
    const chain: unknown = new Proxy(function () {}, {
      get: (_target, key) =>
        key === "then"
          ? (_resolve: unknown, reject: (e: unknown) => void) => reject(failedQuery())
          : chain,
      apply: () => chain,
    });
    return chain as Database;
  }

  test("neither the HTTP handler nor a server-side lookup logs the token", async () => {
    const env = {
      baseURL: "https://os.example.test",
      secret: "x".repeat(32),
      trustedOrigins: ["https://os.example.test"],
      ownerEmail: "owner@example.test",
      secureCookies: false,
      passkey: { rpID: "os.example.test", rpName: "brahua-os", origin: "https://os.example.test" },
    } as unknown as AuthEnv;
    const auth = createAuth(failingDb(), env);
    // Better Auth's signed cookie: `<token>.<base64 HMAC-SHA256>`, URL-encoded.
    const signature = createHmac("sha256", env.secret).update(TOKEN).digest("base64");
    const cookie = `better-auth.session_token=${encodeURIComponent(`${TOKEN}.${signature}`)}`;
    const spies = (["error", "warn", "log", "info", "debug"] as const).map((level) =>
      vi.spyOn(console, level).mockImplementation(() => {}),
    );

    const response = await auth.handler(
      new Request("https://os.example.test/api/auth/get-session", { headers: { cookie } }),
    );
    const lookup = await verifyOwnerSession(
      auth,
      new Headers({ cookie }),
      "owner@example.test",
    ).catch((e: unknown) => e);

    const output = spies.map(logged).join("\n");
    // Positive control: the lookup did reach the failing database and something was logged.
    expect(response.status).toBeGreaterThanOrEqual(500);
    expect(lookup).toBeInstanceOf(OwnerSessionError);
    expect(output).toContain("53000");
    expect(output).not.toContain(TOKEN);
    expect(output).not.toContain("auth_sessions");
  });
});
