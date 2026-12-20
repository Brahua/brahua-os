"use client";

import { Check, X } from "lucide-react";
import { useState } from "react";
import { Key, Lcd } from "@/design-system";
import { oauthResultUrl } from "@/lib/oauth-continue";
import { AGENTS_SETTINGS_COPY, CONSENT_COPY } from "@/modules/agents/agents-copy";

const ERROR_ID = "consent-error";
const loadAuthClient = () => import("@/lib/auth-client").then((module) => module.authClient);

type Pending = "allow" | "cancel" | null;

/**
 * "Permitir" / "Cancelar" for an agent's OAuth request. The client plugin adds the page's signed
 * query (`oauth_query`); the server answers the agent's callback URL (with the code, or with
 * `error=access_denied`), and the browser goes there so the agent can finish.
 */
export function ConsentForm() {
  const [pending, setPending] = useState<Pending>(null);
  const [failed, setFailed] = useState(false);

  async function decide(accept: boolean) {
    // aria-disabled keeps the focused key focusable, so the guard lives here.
    if (pending) return;
    setPending(accept ? "allow" : "cancel");
    setFailed(false);
    try {
      const authClient = await loadAuthClient();
      const { data, error } = await authClient.$fetch<unknown>("/oauth2/consent", {
        method: "POST",
        body: { accept },
        throw: false,
      });
      const url = error ? null : oauthResultUrl(data);
      if (url) {
        window.location.assign(url);
        return;
      }
    } catch {
      // Network failure: fall through to the message.
    }
    setPending(null);
    setFailed(true);
  }

  return (
    <div className="flex flex-col gap-5" aria-busy={pending !== null}>
      <div role="alert" aria-atomic="true">
        {failed ? (
          <Lcd
            id={ERROR_ID}
            tag={<span aria-hidden>{AGENTS_SETTINGS_COPY.title}</span>}
            live={false}
          >
            {CONSENT_COPY.failed}
          </Lcd>
        ) : null}
      </div>
      <Key
        type="button"
        variant="signal"
        size="lg"
        block
        icon={Check}
        aria-disabled={pending !== null}
        aria-describedby={failed ? ERROR_ID : undefined}
        onClick={() => void decide(true)}
      >
        {pending === "allow" ? CONSENT_COPY.allowing : CONSENT_COPY.allow}
      </Key>
      <Key
        type="button"
        size="lg"
        block
        icon={X}
        aria-disabled={pending !== null}
        onClick={() => void decide(false)}
      >
        {pending === "cancel" ? CONSENT_COPY.cancelling : CONSENT_COPY.cancel}
      </Key>
    </div>
  );
}
