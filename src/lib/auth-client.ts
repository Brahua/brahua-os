// Browser client for the Better Auth endpoints. Sign-in goes through the HTTP handler (not
// `auth.api` in a Server Action) so the database-backed rate limit applies to every attempt.
import { oauthProviderClient } from "@better-auth/oauth-provider/client";
import { passkeyClient } from "@better-auth/passkey/client";
import { createAuthClient } from "better-auth/client";

// oauthProviderClient adds the signed OAuth query of the page (an agent connecting, SPEC-agents)
// to sign-in and consent requests; on a normal login page there is none and it does nothing.
export const authClient = createAuthClient({ plugins: [passkeyClient(), oauthProviderClient()] });
