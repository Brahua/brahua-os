// The keys of the advisory locks of `agents` (proposals.ts documents the rules). Plain constants,
// no server-only: scripts and tests take the same locks without importing server code.

/** First key of every advisory lock `agents` takes (its namespace among the app's locks). */
export const AGENTS_ADVISORY_SPACE = 11_000;

/**
 * Second key of one client's quota lock: `(11000, hashtext('agents:quota:<client_id>'))`. The FIRST
 * lock of `create_proposal`: two proposals at once wait for each other, so the count they check
 * against PROPOSALS_PER_DAY includes the other one and the cap can't be passed by racing.
 */
export const agentQuotaKey = (clientId: string) => `agents:quota:${clientId}`;
