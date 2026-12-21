import Link from "next/link";
import { Key } from "@/design-system";
import { AGENTS_PATH } from "../agents-constants";
import { PENDING_CARD_COPY } from "../notify-copy";

/**
 * The card on Hoy (SPEC-agents v1.1 "Hoy"): «N propuestas esperando», linking to /agents. Rendered
 * only when N > 0 (the composition root src/lib/agent-extensions.tsx decides). Client-safe, no
 * animation; the link names the count so it reads alone.
 */
export function PendingProposalsCard({ count }: { count: number }) {
  return (
    <section
      aria-labelledby="pending-proposals-title"
      data-pending-proposals=""
      className="flex max-w-160 flex-col items-start gap-3 rounded-md border border-border-subtle bg-surface-raised p-4"
    >
      <h2 id="pending-proposals-title" className="bo-text-title">
        {PENDING_CARD_COPY.title(count)}
      </h2>
      <p className="bo-text-body-sm text-text-secondary">{PENDING_CARD_COPY.text}</p>
      <Key asChild variant="signal">
        <Link href={AGENTS_PATH}>{PENDING_CARD_COPY.action(count)}</Link>
      </Key>
    </section>
  );
}
