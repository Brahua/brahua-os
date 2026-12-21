// SPEC-agents A2: the OAuth authorization server for the owner's agents, end to end over the
// real Better Auth handler and the test database. The CIMD metadata transport is faked (no
// network): the agent is identified by an HTTPS client_id URL, as Claude Code does.
import { createHash, randomBytes } from "node:crypto";
import { and, eq, isNull, sql } from "drizzle-orm";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { readConsentRequest } from "@/lib/agents-consent";
import { createAgentsMcpHandler } from "@/lib/agents-mcp";
import { mcpResource } from "@/lib/agents-oauth";
import { createAuth, type Auth } from "@/lib/auth";
import { resolveAuthEnv } from "@/lib/auth-env";
import {
  authOauthClients,
  authOauthConsents,
  authOauthRefreshTokens,
} from "@/modules/core/db/auth-oauth-schema";
import { authUsers, authVerifications } from "@/modules/core/db/auth-schema";
import { upsertOwner } from "@/modules/core/owner";
import { listAgentConnections, revokeAgentAccess } from "@/modules/agents/agent-access";
import { testDb } from "./test-db";

const request = vi.hoisted(() => ({ headers: new Headers() }));
vi.mock("server-only", () => ({}));
// /consent reads the signed query with the app's auth instance: here, the test's one.
const current = vi.hoisted(() => ({ auth: null as unknown }));
vi.mock("@/lib/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth")>()),
  getAuth: () => current.auth,
}));
vi.mock("next/headers", () => ({ headers: async () => request.headers }));
vi.mock("@/lib/db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/db")>()),
  getDb: () => testDb,
}));

const BASE_URL = "http://localhost:3417";
const RESOURCE = mcpResource(BASE_URL);
const OWNER = "owner@example.com";
const PASSWORD = "correct horse battery";
const ENV = {
  BETTER_AUTH_SECRET: "test-secret-that-is-at-least-32-characters-long",
  BETTER_AUTH_URL: BASE_URL,
  OWNER_EMAIL: OWNER,
  NODE_ENV: "test",
};

const CLIENT_ID = "https://agents.example/lab/client.json";
// The test agent, and one whose document does not answer (refused after fetching it).
const AGENT_IDS = [CLIENT_ID, "https://agents.example/missing/client.json"];
const REDIRECT_URI = "http://localhost:33418/callback";
const SCOPE = "openid offline_access brahua:read brahua:proposals.write";

/** The agent's CIMD document, served by the fake transport instead of the network. */
const metadataTransport = vi.fn(async (input: RequestInfo | URL) => {
  const url = String(input instanceof Request ? input.url : input);
  if (url !== CLIENT_ID) return new Response("not found", { status: 404 });
  return Response.json(
    {
      client_id: CLIENT_ID,
      client_name: "Lab",
      redirect_uris: [REDIRECT_URI],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    },
    { headers: { "cache-control": "max-age=60" } },
  );
});

/** Payload of a JWT, without verifying it (the MCP route verifies; here we only read claims). */
function decodeJwt(jwt: string): Record<string, unknown> {
  return JSON.parse(Buffer.from(jwt.split(".")[1], "base64url").toString("utf8"));
}

let ipCounter = 0;
const nextIp = () => `198.51.100.${++ipCounter % 250}`;

function headers(extra: Record<string, string> = {}) {
  return { origin: BASE_URL, "x-forwarded-for": nextIp(), ...extra };
}

function cookieFrom(response: Response): string {
  const cookie = response.headers
    .getSetCookie()
    .find((value) => value.includes("better-auth.session_token="));
  if (!cookie) throw new Error("No session cookie in the response");
  return cookie.split(";")[0];
}

function pkce() {
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  return { verifier, challenge };
}

let auth: Auth;

beforeEach(async () => {
  metadataTransport.mockClear();
  auth = createAuth(testDb, resolveAuthEnv(ENV), {
    fetchClientMetadataResource: metadataTransport,
    agentClientIds: AGENT_IDS,
  });
  current.auth = auth;
  await upsertOwner(testDb, { email: OWNER, password: PASSWORD });
});

async function authorize(
  challenge: string,
  cookie?: string,
  { clientId = CLIENT_ID, redirectUri = REDIRECT_URI, scope = SCOPE } = {},
) {
  const url = new URL(`${BASE_URL}/api/auth/oauth2/authorize`);
  url.search = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: redirectUri,
    scope,
    state: "state-123",
    code_challenge: challenge,
    code_challenge_method: "S256",
    resource: RESOURCE,
  }).toString();
  return auth.handler(
    new Request(url, { headers: headers(cookie ? { cookie } : {}), redirect: "manual" }),
  );
}

/** The signed query authorize sends to /login (and then to /consent). */
async function signedQuery(): Promise<URLSearchParams> {
  const response = await authorize(pkce().challenge);
  return new URL(response.headers.get("location") ?? "", BASE_URL).searchParams;
}

/** As Next gives searchParams to a page: a repeated key (the provider's `ba_param`) is an array. */
function toRecord(query: URLSearchParams): Record<string, string | string[]> {
  const record: Record<string, string | string[]> = {};
  for (const key of new Set(query.keys())) {
    const values = query.getAll(key);
    record[key] = values.length === 1 ? values[0] : values;
  }
  return record;
}

/** Runs the whole browser part of the flow and returns the authorization code. */
async function getCode(challenge: string): Promise<{ code: string; cookie: string }> {
  const toLogin = await authorize(challenge);
  const loginUrl = new URL(toLogin.headers.get("location") ?? "", BASE_URL);
  const oauthQuery = loginUrl.search.slice(1);

  const signIn = await auth.handler(
    new Request(`${BASE_URL}/api/auth/sign-in/email`, {
      method: "POST",
      headers: { ...headers(), "content-type": "application/json" },
      body: JSON.stringify({ email: OWNER, password: PASSWORD, oauth_query: oauthQuery }),
    }),
  );
  const cookie = cookieFrom(signIn);
  const { url: consentUrl } = (await signIn.json()) as { url: string };
  const consentQuery = new URL(consentUrl, BASE_URL).search.slice(1);

  const consent = await auth.handler(
    new Request(`${BASE_URL}/api/auth/oauth2/consent`, {
      method: "POST",
      headers: { ...headers({ cookie }), "content-type": "application/json" },
      body: JSON.stringify({ accept: true, oauth_query: consentQuery }),
    }),
  );
  expect(consent.status).toBe(200);
  const { url } = (await consent.json()) as { url: string };
  const redirect = new URL(url);
  expect(`${redirect.origin}${redirect.pathname}`).toBe(REDIRECT_URI);
  expect(redirect.searchParams.get("state")).toBe("state-123");
  return { code: redirect.searchParams.get("code") ?? "", cookie };
}

function token(body: Record<string, string>) {
  return auth.handler(
    new Request(`${BASE_URL}/api/auth/oauth2/token`, {
      method: "POST",
      headers: { ...headers(), "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: CLIENT_ID, resource: RESOURCE, ...body }),
    }),
  );
}

describe("agents OAuth (A2)", () => {
  test("publishes the authorization server and protected resource metadata without a cookie", async () => {
    // RFC 8414 with the issuer path inserted (issuer: <origin>/api/auth).
    const as = await auth.handler(
      new Request(`${BASE_URL}/.well-known/oauth-authorization-server/api/auth`),
    );
    expect(as.status).toBe(200);
    const metadata = (await as.json()) as Record<string, unknown>;
    expect(metadata.client_id_metadata_document_supported).toBe(true);
    // Dynamic Client Registration stays off: only CIMD clients.
    expect(metadata.registration_endpoint).toBeUndefined();

    // RFC 9728 with the resource path inserted (resource: <origin>/api/mcp), the URL MCP clients try.
    const pr = await auth.handler(
      new Request(`${BASE_URL}/.well-known/oauth-protected-resource/api/mcp`),
    );
    expect(pr.status).toBe(200);
    const resource = (await pr.json()) as { resource: string; scopes_supported: string[] };
    expect(resource.resource).toBe(RESOURCE);
    expect(resource.scopes_supported).toEqual(
      expect.arrayContaining(["brahua:read", "brahua:proposals.write"]),
    );
    expect(resource.scopes_supported.join(" ")).not.toMatch(/financ/);
  });

  test("without a session the agent is sent to /login with a signed query", async () => {
    const response = await authorize(pkce().challenge);
    expect(response.status).toBe(302);
    const location = new URL(response.headers.get("location") ?? "", BASE_URL);
    expect(location.pathname).toBe("/login");
    expect(location.searchParams.get("client_id")).toBe(CLIENT_ID);
    expect(location.searchParams.get("sig")).toBeTruthy();
  });

  test("owner signs in, consents, and the agent gets a token bound to the MCP resource", async () => {
    const { verifier, challenge } = pkce();
    const { code } = await getCode(challenge);

    const response = await token({
      grant_type: "authorization_code",
      code,
      redirect_uri: REDIRECT_URI,
      code_verifier: verifier,
    });
    expect(response.status).toBe(200);
    const body = (await response.json()) as { access_token: string; refresh_token?: string };
    const claims = decodeJwt(body.access_token);
    expect(
      claims.aud === RESOURCE || (Array.isArray(claims.aud) && claims.aud.includes(RESOURCE)),
    ).toBe(true);
    expect(String(claims.scope)).toContain("brahua:read");
    expect(body.refresh_token).toBeTruthy();
  });

  test("a wrong PKCE verifier gets no token", async () => {
    const { challenge } = pkce();
    const { code } = await getCode(challenge);
    const response = await token({
      grant_type: "authorization_code",
      code,
      redirect_uri: REDIRECT_URI,
      code_verifier: pkce().verifier,
    });
    expect(response.status).toBe(400);
  });

  test("Ajustes → Agentes lists the connection and revoking stops the refresh token", async () => {
    const { verifier, challenge } = pkce();
    const { code } = await getCode(challenge);
    const issued = (await (
      await token({
        grant_type: "authorization_code",
        code,
        redirect_uri: REDIRECT_URI,
        code_verifier: verifier,
      })
    ).json()) as { refresh_token: string };

    const [owner] = await testDb.select({ id: authUsers.id }).from(authUsers);
    const connections = await listAgentConnections(testDb, owner.id);
    expect(connections).toEqual([
      expect.objectContaining({
        clientId: CLIENT_ID,
        name: "Lab",
        scopes: expect.arrayContaining(["brahua:read"]),
      }),
    ]);

    // Positive control: before revoking, the refresh token works.
    const refreshed = await token({
      grant_type: "refresh_token",
      refresh_token: issued.refresh_token,
    });
    expect(refreshed.status).toBe(200);
    const { refresh_token: current } = (await refreshed.json()) as { refresh_token: string };

    await revokeAgentAccess(testDb, owner.id, CLIENT_ID);

    expect(await listAgentConnections(testDb, owner.id)).toEqual([]);
    expect(await testDb.$count(authOauthConsents)).toBe(0);
    const live = await testDb
      .select({ id: authOauthRefreshTokens.id })
      .from(authOauthRefreshTokens)
      .where(
        and(eq(authOauthRefreshTokens.clientId, CLIENT_ID), isNull(authOauthRefreshTokens.revoked)),
      );
    expect(live).toEqual([]);
    const after = await token({ grant_type: "refresh_token", refresh_token: current });
    expect(after.status).toBe(400);
  });

  test("pnpm auth:owner (recovery) disconnects every agent: consent and refresh token", async () => {
    const { verifier, challenge } = pkce();
    const { code } = await getCode(challenge);
    const issued = (await (
      await token({
        grant_type: "authorization_code",
        code,
        redirect_uri: REDIRECT_URI,
        code_verifier: verifier,
      })
    ).json()) as { refresh_token: string };
    // Positive control: until the recovery, the refresh token works.
    const refreshed = await token({
      grant_type: "refresh_token",
      refresh_token: issued.refresh_token,
    });
    expect(refreshed.status).toBe(200);
    const { refresh_token: current } = (await refreshed.json()) as { refresh_token: string };

    const result = await upsertOwner(testDb, { email: OWNER, password: "a brand new password" });

    expect(result.revokedAgents).toBe(1);
    expect(await testDb.$count(authOauthConsents)).toBe(0);
    expect(await testDb.$count(authOauthRefreshTokens)).toBe(0);
    const after = await token({ grant_type: "refresh_token", refresh_token: current });
    expect(after.status).toBe(400);
  });

  test("a token from the real flow reaches the MCP route until the owner revokes the agent", async () => {
    const { verifier, challenge } = pkce();
    const { code } = await getCode(challenge);
    const { access_token: accessToken } = (await (
      await token({
        grant_type: "authorization_code",
        code,
        redirect_uri: REDIRECT_URI,
        code_verifier: verifier,
      })
    ).json()) as { access_token: string };
    const mcp = createAgentsMcpHandler({ auth, db: testDb, baseURL: BASE_URL });
    const list = () =>
      mcp(
        new Request(RESOURCE, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            accept: "application/json, text/event-stream",
            authorization: `Bearer ${accessToken}`,
          },
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
        }),
      );
    expect((await list()).status).toBe(200);

    const [owner] = await testDb.select({ id: authUsers.id }).from(authUsers);
    await revokeAgentAccess(testDb, owner.id, CLIENT_ID);

    // The JWT has not expired, but the consent is gone: no more access, right away.
    expect((await list()).status).toBe(401);
  });

  test("a recovery under another OWNER_EMAIL also disconnects the previous owner's agents", async () => {
    const { verifier, challenge } = pkce();
    const { code } = await getCode(challenge);
    const issued = (await (
      await token({
        grant_type: "authorization_code",
        code,
        redirect_uri: REDIRECT_URI,
        code_verifier: verifier,
      })
    ).json()) as { refresh_token: string };

    const result = await upsertOwner(testDb, {
      email: "new-owner@example.com",
      password: "a brand new password",
    });

    expect(result).toMatchObject({ created: true, revokedAgents: 1 });
    expect(await testDb.$count(authOauthConsents)).toBe(0);
    const after = await token({ grant_type: "refresh_token", refresh_token: issued.refresh_token });
    expect(after.status).toBe(400);
  });

  test("a code issued before the recovery cannot be exchanged after it", async () => {
    const { verifier, challenge } = pkce();
    const { code } = await getCode(challenge);

    await upsertOwner(testDb, { email: OWNER, password: "a brand new password" });

    const response = await token({
      grant_type: "authorization_code",
      code,
      redirect_uri: REDIRECT_URI,
      code_verifier: verifier,
    });
    expect(response.status).toBe(400);
    expect(await testDb.$count(authOauthRefreshTokens)).toBe(0);
  });

  test("revoking with nothing connected is a no-op, not an error", async () => {
    const [owner] = await testDb.select({ id: authUsers.id }).from(authUsers);
    await expect(revokeAgentAccess(testDb, owner.id, CLIENT_ID)).resolves.toBeUndefined();
  });

  test("revoking another agent leaves this one's access alone", async () => {
    const { verifier, challenge } = pkce();
    const { code } = await getCode(challenge);
    const issued = (await (
      await token({
        grant_type: "authorization_code",
        code,
        redirect_uri: REDIRECT_URI,
        code_verifier: verifier,
      })
    ).json()) as { refresh_token: string };
    const [owner] = await testDb.select({ id: authUsers.id }).from(authUsers);

    await revokeAgentAccess(testDb, owner.id, "https://agents.example/music/client.json");

    expect(await listAgentConnections(testDb, owner.id)).toHaveLength(1);
    const refreshed = await token({
      grant_type: "refresh_token",
      refresh_token: issued.refresh_token,
    });
    expect(refreshed.status).toBe(200);
  });

  test("a code issued before revoking cannot be exchanged after it", async () => {
    const { verifier, challenge } = pkce();
    const { code } = await getCode(challenge);
    const [owner] = await testDb.select({ id: authUsers.id }).from(authUsers);
    const codes = () =>
      testDb.$count(
        authVerifications,
        sql`${authVerifications.value}::jsonb ->> 'type' = 'authorization_code'`,
      );
    expect(await codes()).toBe(1);

    await revokeAgentAccess(testDb, owner.id, CLIENT_ID);

    expect(await codes()).toBe(0);
    const response = await token({
      grant_type: "authorization_code",
      code,
      redirect_uri: REDIRECT_URI,
      code_verifier: verifier,
    });
    expect(response.status).toBe(400);
  });

  test("an authorization code works only once", async () => {
    const { verifier, challenge } = pkce();
    const { code } = await getCode(challenge);
    const body = {
      grant_type: "authorization_code",
      code,
      redirect_uri: REDIRECT_URI,
      code_verifier: verifier,
    };

    expect((await token(body)).status).toBe(200);
    expect((await token(body)).status).toBe(400);
  });
});

describe("who may connect (A2 limits)", () => {
  test("someone who is not the owner cannot sign in to continue the flow", async () => {
    await upsertOwner(testDb, { email: "intruder@example.com", password: PASSWORD });
    const query = await signedQuery();

    const signIn = await auth.handler(
      new Request(`${BASE_URL}/api/auth/sign-in/email`, {
        method: "POST",
        headers: { ...headers(), "content-type": "application/json" },
        body: JSON.stringify({
          email: "intruder@example.com",
          password: PASSWORD,
          oauth_query: query.toString(),
        }),
      }),
    );

    expect(signIn.ok).toBe(false);
    expect(signIn.headers.getSetCookie().join(";")).not.toContain("session_token=");
    expect(await testDb.$count(authOauthConsents)).toBe(0);
  });

  test("consenting without a session is refused", async () => {
    const query = await signedQuery();
    const consent = await auth.handler(
      new Request(`${BASE_URL}/api/auth/oauth2/consent`, {
        method: "POST",
        headers: { ...headers(), "content-type": "application/json" },
        body: JSON.stringify({ accept: true, oauth_query: query.toString() }),
      }),
    );
    expect(consent.status).toBe(401);
    expect(await testDb.$count(authOauthConsents)).toBe(0);
  });

  test("an agent on a host that is not allowed is refused before anything is fetched or stored", async () => {
    const response = await authorize(pkce().challenge, undefined, {
      clientId: "https://evil.example/client.json",
    });

    expect(response.headers.get("location") ?? "").not.toContain("/login");
    expect(metadataTransport).not.toHaveBeenCalled();
    expect(await testDb.$count(authOauthClients)).toBe(0);
    // Positive control: the allowed agent does reach /login.
    expect((await authorize(pkce().challenge)).headers.get("location")).toContain("/login");
  });

  /** Runs the flow as far as it goes for a redirect_uri; returns the URL a code went to, if any. */
  async function codeDestination(redirectUri: string): Promise<string | null> {
    const response = await authorize(pkce().challenge, undefined, { redirectUri });
    const location = new URL(response.headers.get("location") ?? "", BASE_URL);
    if (location.pathname !== "/login")
      return location.searchParams.get("code") ? location.href : null;
    const signIn = await auth.handler(
      new Request(`${BASE_URL}/api/auth/sign-in/email`, {
        method: "POST",
        headers: { ...headers(), "content-type": "application/json" },
        body: JSON.stringify({
          email: OWNER,
          password: PASSWORD,
          oauth_query: location.search.slice(1),
        }),
      }),
    );
    const next = new URL(
      ((await signIn.json().catch(() => ({}))) as { url?: string }).url ?? "/",
      BASE_URL,
    );
    if (next.pathname !== "/consent") return next.searchParams.get("code") ? next.href : null;
    const consent = await auth.handler(
      new Request(`${BASE_URL}/api/auth/oauth2/consent`, {
        method: "POST",
        headers: { ...headers({ cookie: cookieFrom(signIn) }), "content-type": "application/json" },
        body: JSON.stringify({ accept: true, oauth_query: next.search.slice(1) }),
      }),
    );
    const url = ((await consent.json().catch(() => ({}))) as { url?: string }).url;
    return url && new URL(url).searchParams.get("code") ? url : null;
  }

  test("a code only goes to a redirect_uri the agent's document lists", async () => {
    // Another path on loopback, or another host: never.
    expect(await codeDestination("http://localhost:33418/other")).toBeNull();
    expect(await codeDestination("https://evil.example/callback")).toBeNull();
    // Positive control, and RFC 8252: a loopback callback may change its port (the agent picks a
    // free one each time); only the same machine can receive it.
    expect(await codeDestination("http://localhost:40000/callback")).toMatch(
      /^http:\/\/localhost:40000\/callback\?code=/,
    );
  });

  test("a metadata document that does not answer is refused", async () => {
    const response = await authorize(pkce().challenge, undefined, {
      clientId: "https://agents.example/missing/client.json",
    });
    expect(response.headers.get("location") ?? "").not.toContain("/login");
    expect(await testDb.$count(authOauthClients)).toBe(0);
  });
});

describe("/consent reads only what the provider signed", () => {
  test("the signed query as sent is accepted, with the name the agent's document gave", async () => {
    const query = await signedQuery();
    expect(await readConsentRequest(toRecord(query))).toEqual({
      clientId: CLIENT_ID,
      clientName: "Lab",
      scopes: SCOPE.split(" "),
    });
  });

  test("a scope added to the link is refused", async () => {
    const query = await signedQuery();
    query.set("scope", `${SCOPE} brahua:status.write`);
    expect(await readConsentRequest(toRecord(query))).toBeNull();
  });

  test("a second signature or a missing one is refused", async () => {
    const query = await signedQuery();
    const record: Record<string, string | string[]> = toRecord(query);
    expect(await readConsentRequest({ ...record, sig: [query.get("sig") ?? "", "x"] })).toBeNull();
    const unsigned = { ...record };
    delete unsigned.sig;
    expect(await readConsentRequest(unsigned)).toBeNull();
  });

  test("an expired link is refused", async () => {
    const query = await signedQuery();
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(Date.now() + 24 * 3600 * 1000);
      expect(await readConsentRequest(toRecord(query))).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  test("the session JWT endpoint is off; OAuth's token endpoint still answers", async () => {
    const off = await auth.handler(new Request(`${BASE_URL}/api/auth/token`));
    expect(off.status).toBe(404);
    const token = await auth.handler(
      new Request(`${BASE_URL}/api/auth/oauth2/token`, { method: "POST" }),
    );
    expect(token.status).not.toBe(404);
  });
});
