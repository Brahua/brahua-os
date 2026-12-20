"use client";

import { Unplug } from "lucide-react";
import { useState } from "react";
import { Key, Lcd } from "@/design-system";
import { revokeAgentAction } from "@/modules/agents/actions";
import { AGENTS_SETTINGS_COPY, CONSENT_COPY } from "@/modules/agents/agents-copy";

export type AgentConnectionView = {
  clientId: string;
  name: string | null;
  connectedOn: string | null;
};

type Notice = { kind: "done" | "failed"; text: string } | null;

/** One row per connected agent with "Revocar acceso"; the server re-renders the list after. */
export function AgentConnectionList({ connections }: { connections: AgentConnectionView[] }) {
  const [pending, setPending] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice>(null);

  async function revoke(connection: AgentConnectionView) {
    // aria-disabled keeps the focused key focusable, so the guard lives here.
    if (pending) return;
    setPending(connection.clientId);
    setNotice(null);
    const label = connection.name ?? CONSENT_COPY.unknownAgent;
    try {
      const result = await revokeAgentAction({ clientId: connection.clientId });
      setNotice(
        result.ok
          ? { kind: "done", text: AGENTS_SETTINGS_COPY.revoked(label) }
          : { kind: "failed", text: AGENTS_SETTINGS_COPY.revokeFailed },
      );
    } catch {
      setNotice({ kind: "failed", text: AGENTS_SETTINGS_COPY.revokeFailed });
    } finally {
      setPending(null);
    }
  }

  return (
    <div className="flex w-full max-w-140 flex-col gap-4">
      {/* Always rendered so the result is announced as soon as it appears. */}
      <div role="status" aria-atomic="true">
        {notice ? (
          <Lcd tag={<span aria-hidden>Agentes</span>} live={false}>
            {notice.text}
          </Lcd>
        ) : null}
      </div>
      {connections.length === 0 ? (
        <p className="bo-text-body text-text-secondary">{AGENTS_SETTINGS_COPY.empty}</p>
      ) : (
        <ul className="flex flex-col gap-3" aria-label={AGENTS_SETTINGS_COPY.title}>
          {connections.map((connection) => {
            const label = connection.name ?? CONSENT_COPY.unknownAgent;
            return (
              <li key={connection.clientId} className="bo-card flex flex-col gap-3 p-4">
                <div className="flex flex-col gap-1">
                  <p className="bo-text-title">{label}</p>
                  {connection.connectedOn ? (
                    <p className="bo-text-body-sm text-text-secondary">
                      {AGENTS_SETTINGS_COPY.connectedOn(connection.connectedOn)}
                    </p>
                  ) : null}
                  <p className="bo-text-caption break-all text-text-secondary">
                    {connection.clientId}
                  </p>
                </div>
                <Key
                  type="button"
                  icon={Unplug}
                  aria-disabled={pending !== null}
                  aria-label={`${AGENTS_SETTINGS_COPY.revoke}: ${label}`}
                  onClick={() => void revoke(connection)}
                >
                  {pending === connection.clientId
                    ? AGENTS_SETTINGS_COPY.revoking
                    : AGENTS_SETTINGS_COPY.revoke}
                </Key>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
