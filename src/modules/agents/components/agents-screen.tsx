"use client";

import { useId, useRef, useState, useTransition } from "react";
import { Key, Led, ListRow, SectionLabel, Sheet, TextArea } from "@/design-system";
import { UNEXPECTED_ERROR_MESSAGE, type ActionResult } from "@/lib/action-result";
import { cn } from "@/lib/cn";
import { Markdown } from "@/lib/markdown/markdown";
import { useIsDesktop } from "@/lib/use-is-desktop";
import {
  ScreenServicesProvider,
  useRequiredScreenServices,
} from "@/modules/core/components/screen-services";
import { PROPOSAL_NOTE_MAX_LENGTH, type AgentState } from "../agents-constants";
import { AGENT_LABELS, AGENTS_PAGE_COPY as COPY, formatProposalDate } from "../agents-copy";
import type { AgentStrip, Decision, DecisionStamp, InboxProposal } from "../decisions";
import { decideProposalAction, undoProposalDecisionAction } from "../inbox-actions";

// /agents (SPEC-agents v1.1 "Pantallas", A5): the agents' status strip, the inbox of pending
// proposals and the history. A proposal opens a sheet with its whole text and, while pending,
// «Aprobar» / «Rechazar» with an optional note. The decision waits for the server (no optimistic
// move: a proposal the agent withdrew meanwhile must not look decided), then the sheet closes, a
// notice offers the exact «Deshacer» and focus goes to the neighbouring proposal.

export type AgentsScreenProps = {
  agents: AgentStrip[];
  pending: InboxProposal[];
  history: InboxProposal[];
};

export function AgentsScreen(props: AgentsScreenProps) {
  return (
    <ScreenServicesProvider label={COPY.noticesLabel} actionHint={COPY.actionHint}>
      <AgentsContent {...props} />
    </ScreenServicesProvider>
  );
}

const INBOX_HEADING_ID = "agents-inbox-heading";
const INBOX_ROW = '[data-proposal-status="pending"]';

/** Moves focus to a proposal's row once it is on screen, or to the inbox heading. */
function focusProposal(id: string | null) {
  // Only the inbox: the same id may still be in the history list, about to unmount.
  const row = id
    ? document.querySelector<HTMLElement>(`${INBOX_ROW}[data-proposal-id="${id}"]`)
    : null;
  (row ?? document.getElementById(INBOX_HEADING_ID))?.focus();
}

/** Waits a few frames for a proposal's row to render (after a refresh), then focuses it. */
function focusWhenShown(id: string, framesLeft = 30) {
  requestAnimationFrame(() => {
    if (document.querySelector(`${INBOX_ROW}[data-proposal-id="${id}"]`) || framesLeft === 0)
      focusProposal(id);
    else focusWhenShown(id, framesLeft - 1);
  });
}

function AgentsContent({ agents, pending, history }: AgentsScreenProps) {
  const { toaster, announce } = useRequiredScreenServices();
  const [openId, setOpenId] = useState<string | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  // Where focus goes once the sheet has closed after a decision (the opener is gone).
  const focusAfterClose = useRef<string | null | undefined>(undefined);
  const isDesktop = useIsDesktop();

  // The last version seen: a proposal that leaves both lists while open (deleted) still closes
  // normally (exit animation, focus back) instead of unmounting the sheet.
  const [lastSeen, setLastSeen] = useState<InboxProposal | null>(null);
  const found = [...pending, ...history].find((item) => item.id === openId) ?? null;
  if (found && found !== lastSeen) setLastSeen(found);
  const proposal = found ?? (lastSeen?.id === openId ? lastSeen : null);

  function open(id: string) {
    focusAfterClose.current = undefined;
    setOpenId(id);
    setSheetOpen(true);
  }

  async function undo(stamp: DecisionStamp) {
    let result: ActionResult<null>;
    try {
      result = await undoProposalDecisionAction(stamp);
    } catch {
      result = { ok: false, error: COPY.undoFailed };
    }
    if (result.ok) {
      announce(COPY.undone);
      // The proposal comes back to the inbox with the page's next render: focus it then.
      focusWhenShown(stamp.id);
    } else {
      toaster.push({ title: COPY.decidedTitle(stamp.decision), text: result.error, tone: "error" });
    }
  }

  function decided(stamp: DecisionStamp, title: string) {
    const index = pending.findIndex((item) => item.id === stamp.id);
    const neighbour = pending[index + 1] ?? pending[index - 1] ?? null;
    focusAfterClose.current = neighbour?.id ?? null;
    setSheetOpen(false);
    toaster.push({
      title: COPY.decidedTitle(stamp.decision),
      text: COPY.decidedText(title),
      action: { label: COPY.undo, run: () => void undo(stamp) },
    });
  }

  return (
    <div className="mx-auto flex w-full max-w-(--content-max) flex-col gap-8 px-4 py-8 md:px-6 lg:py-12">
      <header className="flex flex-col gap-3">
        <h1 className="bo-text-display">{COPY.title}</h1>
        <p className="bo-text-body max-w-140 text-text-secondary">{COPY.intro}</p>
      </header>

      <AgentStatusStrip agents={agents} />

      <section aria-labelledby={INBOX_HEADING_ID} className="flex flex-col gap-3">
        <SectionLabel
          as="h2"
          id={INBOX_HEADING_ID}
          tabIndex={-1}
          title={COPY.inbox}
          count={pending.length}
          signal={pending.length > 0}
          className="outline-none"
        />
        {pending.length === 0 ? (
          <p className="bo-text-body-sm text-text-secondary">{COPY.inboxEmpty}</p>
        ) : (
          <ul className="bo-list" aria-labelledby={INBOX_HEADING_ID}>
            {pending.map((item) => (
              <li key={item.id}>
                <ProposalRow proposal={item} onOpen={open} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="agents-history-heading" className="flex flex-col gap-3">
        <SectionLabel as="h2" id="agents-history-heading" title={COPY.history} />
        {history.length === 0 ? (
          <p className="bo-text-body-sm text-text-secondary">{COPY.historyEmpty}</p>
        ) : (
          <ul className="bo-list" aria-labelledby="agents-history-heading">
            {history.map((item) => (
              <li key={item.id}>
                <ProposalRow proposal={item} onOpen={open} />
              </li>
            ))}
          </ul>
        )}
      </section>

      {proposal ? (
        <Sheet
          open={sheetOpen}
          onOpenChange={setSheetOpen}
          variant={isDesktop ? "side" : "bottom"}
          title={proposal.title}
          subtitle={COPY.signedBy(proposal.agent, formatProposalDate(proposal.createdAt))}
          focusTitleOnOpen
          onClosed={() => {
            if (focusAfterClose.current !== undefined) focusProposal(focusAfterClose.current);
            focusAfterClose.current = undefined;
          }}
          footer={
            proposal.status === "pending" ? (
              <DecisionForm key={proposal.id} proposal={proposal} onDecided={decided} />
            ) : undefined
          }
        >
          <ProposalDetail proposal={proposal} />
        </Sheet>
      ) : null}
    </div>
  );
}

function AgentLed({ state }: { state: AgentState }) {
  if (state === "working") return <Led signal on />;
  return (
    <Led
      on={state === "waiting"}
      className={state === "waiting" ? "bo-agent-led--waiting" : "bo-agent-led--idle"}
    />
  );
}

/** One entry per agent: LED (orange working, white waiting, off idle), state in words, its line. */
export function AgentStatusStrip({ agents }: { agents: AgentStrip[] }) {
  return (
    <section aria-label={COPY.stripLabel} className="bo-lcd bo-lcd--block bo-agent-strip">
      <ul className="flex flex-col gap-2">
        {agents.map((agent) => (
          <li key={agent.agent} className="bo-agent-strip__entry" data-agent-state={agent.state}>
            <AgentLed state={agent.state} />
            <span className="bo-agent-strip__name">{AGENT_LABELS[agent.agent]}</span>
            <span className="bo-agent-strip__state">{COPY.stateLabel(agent.state)}</span>
            <span className="bo-agent-strip__activity">{agent.activity ?? COPY.noActivity}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function ProposalRow({
  proposal,
  onOpen,
}: {
  proposal: InboxProposal;
  onOpen: (id: string) => void;
}) {
  return (
    <ListRow
      onClick={() => onOpen(proposal.id)}
      data-proposal-id={proposal.id}
      data-proposal-status={proposal.status}
      aria-haspopup="dialog"
      title={proposal.title}
      subtitle={COPY.signedBy(proposal.agent, formatProposalDate(proposal.createdAt))}
      trailing={
        proposal.status === "pending" ? undefined : (
          <span className="bo-text-label text-text-secondary">
            {COPY.statusLabel(proposal.status)}
          </span>
        )
      }
      className="bo-agent-proposal-row"
    />
  );
}

function ProposalDetail({ proposal }: { proposal: InboxProposal }) {
  return (
    <div className="flex flex-col gap-5">
      <p className="bo-text-body-sm text-text-secondary">{COPY.selfDeclared}</p>
      {proposal.status !== "pending" ? (
        <p className="bo-text-label">
          {COPY.statusLabel(proposal.status)}
          {proposal.decidedAt ? ` · ${formatProposalDate(proposal.decidedAt)}` : ""}
        </p>
      ) : null}
      <DetailBlock title={COPY.context}>
        <Markdown headingOffset={3} showLinkUrls>
          {proposal.body}
        </Markdown>
      </DetailBlock>
      {proposal.options.length > 0 ? (
        <DetailBlock title={COPY.options}>
          <ol className="bo-text-body flex list-decimal flex-col gap-1 pl-5">
            {proposal.options.map((option, index) => (
              <li key={index}>{option}</li>
            ))}
          </ol>
        </DetailBlock>
      ) : null}
      <DetailBlock title={COPY.recommendation}>
        <p className="bo-text-body whitespace-pre-line">{proposal.recommendation}</p>
      </DetailBlock>
      {proposal.ifNotDone ? (
        <DetailBlock title={COPY.ifNotDone}>
          <p className="bo-text-body whitespace-pre-line">{proposal.ifNotDone}</p>
        </DetailBlock>
      ) : null}
      {proposal.ownerNote ? (
        <DetailBlock title={COPY.ownerNote}>
          <p className="bo-text-body whitespace-pre-line">{proposal.ownerNote}</p>
        </DetailBlock>
      ) : null}
    </div>
  );
}

function DetailBlock({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex min-w-0 flex-col gap-2">
      <SectionLabel as="h3" title={title} />
      <div className="min-w-0 break-words">{children}</div>
    </section>
  );
}

function DecisionForm({
  proposal,
  onDecided,
}: {
  proposal: InboxProposal;
  onDecided: (stamp: DecisionStamp, title: string) => void;
}) {
  const [note, setNote] = useState("");
  // Said inside the sheet: the modal hides the page's notices from screen readers.
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState<Decision | null>(null);
  const [, startTransition] = useTransition();
  const noteId = useId();
  const tooLong = [...note.normalize("NFC").trim()].length > PROPOSAL_NOTE_MAX_LENGTH;

  function decide(decision: Decision) {
    // aria-disabled, never disabled (the key may have focus): this guard ignores the press.
    if (saving || tooLong) return;
    setSaving(decision);
    setError(null);
    startTransition(async () => {
      let result: ActionResult<DecisionStamp>;
      try {
        result = await decideProposalAction({ id: proposal.id, decision, note });
      } catch {
        result = { ok: false, error: UNEXPECTED_ERROR_MESSAGE };
      }
      setSaving(null);
      if (result.ok) onDecided(result.data, proposal.title);
      else setError(result.error);
    });
  }

  const busy = saving !== null;
  return (
    <div className="flex w-full flex-col gap-3">
      <TextArea
        id={noteId}
        label={COPY.note}
        help={COPY.noteHelp(PROPOSAL_NOTE_MAX_LENGTH)}
        error={tooLong ? COPY.noteTooLong(PROPOSAL_NOTE_MAX_LENGTH) : undefined}
        value={note}
        rows={2}
        onChange={(event) => setNote(event.target.value)}
        readOnly={busy}
      />
      <p role="alert" className="bo-text-body-sm text-signal-text empty:hidden">
        {error}
      </p>
      <div className="flex flex-wrap gap-2">
        <Key
          variant="signal"
          className={cn("min-w-0 flex-1", (busy || tooLong) && "is-disabled")}
          aria-disabled={busy || tooLong || undefined}
          onClick={() => decide("approved")}
        >
          {saving === "approved" ? COPY.approving : COPY.approve}
        </Key>
        <Key
          className={cn("min-w-0 flex-1", (busy || tooLong) && "is-disabled")}
          aria-disabled={busy || tooLong || undefined}
          onClick={() => decide("rejected")}
        >
          {saving === "rejected" ? COPY.rejecting : COPY.reject}
        </Key>
      </div>
    </div>
  );
}
