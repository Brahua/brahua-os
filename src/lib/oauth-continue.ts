// After a sign-in that started in an agent's OAuth flow (SPEC-agents, A2), Better Auth answers
// `{ redirect: true, url }`: the consent page, or the agent's callback if it already consented.
// The login page follows it instead of going to "/". Client-safe; no server imports.

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** The URL to continue to, or null for a normal sign-in. Only http(s) and same-origin paths. */
export function oauthContinueUrl(data: unknown): string | null {
  if (typeof data !== "object" || data === null) return null;
  const { redirect } = data as { redirect?: unknown };
  return redirect === true ? oauthResultUrl(data) : null;
}

/**
 * The `url` of an OAuth answer that always carries one (POST /oauth2/consent: the agent's
 * callback with the code, or with `error=access_denied`). Same rules: http(s) or a local path.
 */
export function oauthResultUrl(data: unknown): string | null {
  if (typeof data !== "object" || data === null) return null;
  const { url } = data as { url?: unknown };
  if (typeof url !== "string") return null;
  if (url.startsWith("/") && !url.startsWith("//")) return url;
  try {
    const { protocol, hostname } = new URL(url);
    if (protocol === "https:") return url;
    // Plain http only for an agent's loopback callback (RFC 8252), never another host.
    return protocol === "http:" && LOOPBACK_HOSTS.has(hostname) ? url : null;
  } catch {
    return null;
  }
}
