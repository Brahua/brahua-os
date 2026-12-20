// Tables of the OAuth/MCP authorization server (SPEC-agents, A2): the `jwt`, `mcp`
// (@better-auth/oauth-provider) and `cimd` plugins of Better Auth 1.7.31. Field keys are the plugin
// field names (the Drizzle adapter maps by key); columns follow the repo's snake_case. On Postgres
// the adapter stores `string[]` as `text[]` and `json` as `jsonb` (supportsArrays/supportsJSON).
// Model names are OAUTH_MODEL_NAMES in src/lib/agents-oauth.ts; keep both in sync.
import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { authSessions, authUsers } from "./auth-schema";

const ts = (name: string) => timestamp(name, { withTimezone: true });

export const authJwks = pgTable("auth_jwks", {
  id: text("id").primaryKey(),
  publicKey: text("public_key").notNull(),
  privateKey: text("private_key").notNull(),
  createdAt: ts("created_at").notNull(),
  expiresAt: ts("expires_at"),
  alg: text("alg"),
  crv: text("crv"),
});

export const authOauthClients = pgTable(
  "auth_oauth_clients",
  {
    id: text("id").primaryKey(),
    clientId: text("client_id").notNull().unique(),
    clientSecret: text("client_secret"),
    clientDiscoveryId: text("client_discovery_id"),
    disabled: boolean("disabled").default(false),
    skipConsent: boolean("skip_consent"),
    enableEndSession: boolean("enable_end_session"),
    subjectType: text("subject_type"),
    scopes: text("scopes").array(),
    clientCredentialsScopes: text("client_credentials_scopes").array(),
    userId: text("user_id").references(() => authUsers.id),
    createdAt: ts("created_at"),
    updatedAt: ts("updated_at"),
    name: text("name"),
    uri: text("uri"),
    icon: text("icon"),
    contacts: text("contacts").array(),
    tos: text("tos"),
    policy: text("policy"),
    softwareId: text("software_id"),
    softwareVersion: text("software_version"),
    softwareStatement: text("software_statement"),
    redirectUris: text("redirect_uris").array().notNull(),
    postLogoutRedirectUris: text("post_logout_redirect_uris").array(),
    backchannelLogoutUri: text("backchannel_logout_uri"),
    backchannelLogoutSessionRequired: boolean("backchannel_logout_session_required"),
    tokenEndpointAuthMethod: text("token_endpoint_auth_method"),
    applicationType: text("application_type"),
    jwks: text("jwks"),
    jwksUri: text("jwks_uri"),
    grantTypes: text("grant_types").array(),
    responseTypes: text("response_types").array(),
    requirePKCE: boolean("require_pkce"),
    dpopBoundAccessTokens: boolean("dpop_bound_access_tokens").default(false),
    referenceId: text("reference_id"),
    metadata: jsonb("metadata"),
  },
  (table) => [index("auth_oauth_clients_user_id_idx").on(table.userId)],
);

export const authOauthResources = pgTable("auth_oauth_resources", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull().unique(),
  name: text("name").notNull(),
  accessTokenTtl: integer("access_token_ttl"),
  refreshTokenTtl: integer("refresh_token_ttl"),
  signingAlgorithm: text("signing_algorithm"),
  signingKeyId: text("signing_key_id"),
  allowedScopes: text("allowed_scopes").array(),
  customClaims: jsonb("custom_claims"),
  dpopBoundAccessTokensRequired: boolean("dpop_bound_access_tokens_required").default(false),
  disabled: boolean("disabled").default(false),
  createdAt: ts("created_at"),
  updatedAt: ts("updated_at"),
  policyVersion: integer("policy_version").default(1),
  metadata: jsonb("metadata"),
});

export const authOauthClientResources = pgTable(
  "auth_oauth_client_resources",
  {
    id: text("id").primaryKey(),
    clientId: text("client_id")
      .notNull()
      .references(() => authOauthClients.clientId, { onDelete: "cascade" }),
    resourceId: text("resource_id")
      .notNull()
      .references(() => authOauthResources.identifier, { onDelete: "cascade" }),
    metadata: jsonb("metadata"),
    createdAt: ts("created_at"),
  },
  (table) => [
    index("auth_oauth_client_resources_client_id_idx").on(table.clientId),
    index("auth_oauth_client_resources_resource_id_idx").on(table.resourceId),
    // The plugin relies on one row per pair (its "alreadyLinked" answer is this violation).
    uniqueIndex("auth_oauth_client_resources_client_resource_key").on(
      table.clientId,
      table.resourceId,
    ),
  ],
);

export const authOauthRefreshTokens = pgTable(
  "auth_oauth_refresh_tokens",
  {
    id: text("id").primaryKey(),
    token: text("token").notNull().unique(),
    clientId: text("client_id")
      .notNull()
      .references(() => authOauthClients.clientId),
    sessionId: text("session_id").references(() => authSessions.id, { onDelete: "set null" }),
    userId: text("user_id")
      .notNull()
      .references(() => authUsers.id),
    referenceId: text("reference_id"),
    authorizationCodeId: text("authorization_code_id"),
    resources: text("resources").array(),
    requestedUserInfoClaims: text("requested_user_info_claims").array(),
    expiresAt: ts("expires_at"),
    createdAt: ts("created_at"),
    revoked: ts("revoked"),
    rotatedAt: ts("rotated_at"),
    rotationReplayResponse: text("rotation_replay_response"),
    rotationReplayExpiresAt: ts("rotation_replay_expires_at"),
    authTime: ts("auth_time"),
    confirmation: jsonb("confirmation"),
    scopes: text("scopes").array().notNull(),
  },
  (table) => [
    index("auth_oauth_refresh_tokens_client_id_idx").on(table.clientId),
    index("auth_oauth_refresh_tokens_session_id_idx").on(table.sessionId),
    index("auth_oauth_refresh_tokens_user_id_idx").on(table.userId),
    index("auth_oauth_refresh_tokens_authorization_code_id_idx").on(table.authorizationCodeId),
  ],
);

export const authOauthAccessTokens = pgTable(
  "auth_oauth_access_tokens",
  {
    id: text("id").primaryKey(),
    token: text("token").unique(),
    clientId: text("client_id")
      .notNull()
      .references(() => authOauthClients.clientId),
    sessionId: text("session_id").references(() => authSessions.id, { onDelete: "set null" }),
    userId: text("user_id").references(() => authUsers.id),
    referenceId: text("reference_id"),
    authorizationCodeId: text("authorization_code_id"),
    resources: text("resources").array(),
    requestedUserInfoClaims: text("requested_user_info_claims").array(),
    refreshId: text("refresh_id").references(() => authOauthRefreshTokens.id),
    expiresAt: ts("expires_at"),
    createdAt: ts("created_at"),
    revoked: ts("revoked"),
    confirmation: jsonb("confirmation"),
    scopes: text("scopes").array().notNull(),
  },
  (table) => [
    index("auth_oauth_access_tokens_client_id_idx").on(table.clientId),
    index("auth_oauth_access_tokens_session_id_idx").on(table.sessionId),
    index("auth_oauth_access_tokens_user_id_idx").on(table.userId),
    index("auth_oauth_access_tokens_authorization_code_id_idx").on(table.authorizationCodeId),
    index("auth_oauth_access_tokens_refresh_id_idx").on(table.refreshId),
  ],
);

export const authOauthConsents = pgTable(
  "auth_oauth_consents",
  {
    id: text("id").primaryKey(),
    clientId: text("client_id")
      .notNull()
      .references(() => authOauthClients.clientId),
    userId: text("user_id").references(() => authUsers.id),
    referenceId: text("reference_id"),
    resources: text("resources").array(),
    requestedUserInfoClaims: text("requested_user_info_claims").array(),
    scopes: text("scopes").array().notNull(),
    createdAt: ts("created_at"),
    updatedAt: ts("updated_at"),
  },
  (table) => [
    index("auth_oauth_consents_client_id_idx").on(table.clientId),
    index("auth_oauth_consents_user_id_idx").on(table.userId),
  ],
);

export const authOauthClientAssertions = pgTable("auth_oauth_client_assertions", {
  id: text("id").primaryKey(),
  expiresAt: ts("expires_at").notNull(),
});

/** Better Auth model → Drizzle table, merged into the adapter schema in src/lib/auth.ts. */
export const authOauthSchema = {
  auth_jwks: authJwks,
  auth_oauth_clients: authOauthClients,
  auth_oauth_resources: authOauthResources,
  auth_oauth_client_resources: authOauthClientResources,
  auth_oauth_refresh_tokens: authOauthRefreshTokens,
  auth_oauth_access_tokens: authOauthAccessTokens,
  auth_oauth_consents: authOauthConsents,
  auth_oauth_client_assertions: authOauthClientAssertions,
};
