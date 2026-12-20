import type { Metadata } from "next";
import { Lcd, Led } from "@/design-system";
import { readConsentRequest } from "@/lib/agents-consent";
import { requireOwner } from "@/lib/auth";
import { CONSENT_COPY, consentScopeLines } from "@/modules/agents/agents-copy";
import { ConsentForm } from "./consent-form";

export const metadata: Metadata = {
  title: "Conectar un agente · brahua-os",
  robots: { index: false, follow: false },
};

/**
 * OAuth consent for the owner's agents (SPEC-agents, A2). Better Auth sends the owner here after
 * sign-in with the agent's signed request; "Permitir" finishes it and returns to the agent.
 */
export default async function ConsentPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireOwner();
  const consent = await readConsentRequest(await searchParams);

  return (
    <main className="bo-safe-area flex flex-1 flex-col">
      <div className="flex flex-1 items-center justify-center px-4 py-12">
        <div className="flex w-full max-w-100 flex-col gap-8">
          <header className="flex flex-col gap-3">
            <p className="bo-text-label flex items-center gap-2 text-text-secondary">
              <Led signal on size="sm" />
              brahua-os · Agentes
            </p>
            <h1 className="bo-text-display">{CONSENT_COPY.title}</h1>
          </header>
          {consent ? (
            <>
              <section className="flex flex-col gap-3" aria-labelledby="consent-intro">
                <p id="consent-intro" className="bo-text-body">
                  {CONSENT_COPY.intro(consent.clientName ?? CONSENT_COPY.unknownAgent)}
                </p>
                <ul className="bo-text-body flex list-disc flex-col gap-2 pl-5 text-text-secondary">
                  {consentScopeLines(consent.scopes).map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
                <p className="bo-text-caption text-text-secondary break-all">{consent.clientId}</p>
              </section>
              <ConsentForm />
            </>
          ) : (
            <Lcd tag={<span aria-hidden>Agentes</span>}>{CONSENT_COPY.invalid}</Lcd>
          )}
        </div>
      </div>
    </main>
  );
}
