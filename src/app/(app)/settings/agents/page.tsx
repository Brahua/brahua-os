import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Icon } from "@/design-system";
import { requireOwner } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { formatPasskeyDate } from "@/modules/core/passkeys";
import { listAgentConnections } from "@/modules/agents/agent-access";
import { AGENTS_SETTINGS_COPY } from "@/modules/agents/agents-copy";
import { AgentConnectionList } from "./_components/agent-connection-list";

export const metadata: Metadata = { title: "Agentes · brahua-os" };

/** Ajustes → Agentes (SPEC-agents, A2): the agents with access, and "Revocar acceso". */
export default async function AgentsSettingsPage() {
  const session = await requireOwner();
  const connections = await listAgentConnections(getDb(), session.user.id);

  return (
    <div className="mx-auto flex w-full max-w-(--content-max) flex-col gap-10 px-4 py-8 md:px-6 lg:py-12">
      <div className="flex flex-col gap-4">
        <Link
          href="/settings"
          className="bo-text-body-sm flex min-h-11 w-fit items-center gap-2 rounded-md text-text-secondary hover:text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        >
          <Icon icon={ArrowLeft} size="sm" />
          Ajustes
        </Link>
        <h1 className="bo-text-display">{AGENTS_SETTINGS_COPY.title}</h1>
        <p className="bo-text-body max-w-140 text-text-secondary">{AGENTS_SETTINGS_COPY.intro}</p>
      </div>
      <AgentConnectionList
        connections={connections.map((connection) => ({
          clientId: connection.clientId,
          name: connection.name,
          connectedOn: connection.connectedAt ? formatPasskeyDate(connection.connectedAt) : null,
        }))}
      />
    </div>
  );
}
