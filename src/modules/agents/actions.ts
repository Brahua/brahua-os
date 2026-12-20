"use server";

// Server Action of Ajustes → Agentes (SPEC-agents, A2): revoke an agent's access. Owner first,
// Zod, an ActionResult (ownerAction). The agent loses its consent and its refresh tokens.
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { ok, type ActionResult } from "@/lib/action-result";
import { getDb } from "@/lib/db";
import { ownerAction } from "@/lib/owner-action";
import { revokeAgentAccess } from "./agent-access";

/** A client_id is printable ASCII (the plugin's own rule) and CIMD ids are HTTPS URLs. */
const revokeInput = z.object({
  clientId: z
    .string()
    .min(1)
    .max(2048)
    .regex(/^[\x20-\x7E]+$/),
});

const revoke = ownerAction(
  revokeInput,
  async ({ clientId }, session): Promise<ActionResult<null>> => {
    await revokeAgentAccess(getDb(), session.user.id, clientId);
    revalidatePath("/settings/agents");
    return ok(null);
  },
  { name: "agents.revoke" },
);

export async function revokeAgentAction(input: unknown) {
  return revoke(input);
}
