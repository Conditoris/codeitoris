/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import {
  turnItemDetailRevision,
  turnItemNeedsDetailFetch,
} from "@t3tools/client-runtime/work-log/item-detail";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { XIcon } from "lucide-react";
import type { ReactNode } from "react";

import ChatMarkdown from "~/components/ChatMarkdown";
import { Button } from "~/components/ui/button";
import { useQuietThreadProjection } from "~/state/entities";
import { useTurnItemDetail } from "~/state/queries";

import { StatusPill } from "../StatusPill";
import { agentStatePresentation, type AgentWork, type IdeAgent } from "./ideAgents";

/**
 * The full prompt and result of a settled subagent, which the projection sends as previews.
 * Fetched from its turn item in the session's thread.
 */
function useFullWork(sessionRef: ScopedThreadRef, work: AgentWork): AgentWork {
  const projection = useQuietThreadProjection(sessionRef)?.projection ?? null;
  const item =
    work.nodeId === null
      ? undefined
      : projection?.turnItems.find(
          (candidate) => candidate.type === "subagent" && candidate.subagentId === work.nodeId,
        );
  const subagentItem = item?.type === "subagent" ? item : null;
  const detail = useTurnItemDetail(
    subagentItem !== null && turnItemNeedsDetailFetch(subagentItem)
      ? {
          environmentId: sessionRef.environmentId,
          threadId: subagentItem.threadId,
          itemId: subagentItem.id,
          revision: turnItemDetailRevision(subagentItem),
        }
      : null,
  );
  const fetched = detail.data?.item?.type === "subagent" ? detail.data.item : subagentItem;
  if (fetched === null || fetched === undefined) return work;
  return {
    ...work,
    prompt: fetched.prompt.trim() || work.prompt,
    result: fetched.result?.trim() || work.result,
  };
}

function Section({ title, children }: { readonly title: string; readonly children: ReactNode }) {
  return (
    <section aria-label={title} className="flex min-w-0 flex-col gap-1.5">
      <h3 className="text-xs font-medium text-muted-foreground">{title}</h3>
      {children}
    </section>
  );
}

/**
 * What a subagent without a thread of its own was asked and what it did, in place of the open
 * files. Read only: such a subagent takes no messages. Updates while it runs.
 */
export function SubagentWork({
  agent,
  work,
  sessionRef,
  folder,
  onClose,
}: {
  readonly agent: IdeAgent;
  readonly work: AgentWork;
  readonly sessionRef: ScopedThreadRef;
  readonly folder: string;
  readonly onClose: () => void;
}) {
  const full = useFullWork(sessionRef, work);
  const presentation = agentStatePresentation(agent.state);
  const markdown = (text: string) => (
    <ChatMarkdown text={text} cwd={folder} threadRef={sessionRef} isStreaming={false} />
  );
  const finished = agent.state === "done" || agent.state === "failed" || agent.state === "stopped";
  return (
    <section aria-label={`Subagent ${agent.title}`} className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-9 shrink-0 items-center gap-2 border-b pr-1 pl-3">
        <h2 className="min-w-0 truncate text-sm font-medium">{agent.title}</h2>
        <StatusPill
          tone={presentation.tone}
          glyph={presentation.glyph}
          label={presentation.label}
        />
        {full.model === null ? null : (
          <span className="truncate text-xs text-muted-foreground">{full.model}</span>
        )}
        <span className="flex-1" />
        <Button variant="ghost" size="icon-xs" aria-label="Show the files" onClick={onClose}>
          <XIcon />
        </Button>
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-4 py-3">
        <p className="text-xs text-muted-foreground">
          This subagent ran inside the main agent and has no chat of its own, so it takes no
          messages. Its changes are in the session's files.
        </p>
        {full.prompt === null ? null : <Section title="Asked to">{markdown(full.prompt)}</Section>}
        {full.error === null ? null : (
          <Section title="Error">
            <p className="whitespace-pre-wrap break-words text-sm text-destructive-foreground">
              {full.error}
            </p>
          </Section>
        )}
        {full.result !== null ? (
          <Section title="Result">{markdown(full.result)}</Section>
        ) : full.progress !== null ? (
          <Section title={finished ? "Last progress" : "Progress"}>
            <p className="whitespace-pre-wrap break-words text-sm">{full.progress}</p>
          </Section>
        ) : null}
        {full.activity.length === 0 ? null : (
          <Section title="Recent activity">
            <ol className="m-0 flex list-none flex-col gap-1 p-0 text-sm">
              {full.activity.map((entry) => (
                <li key={`${entry.at}:${entry.summary}`} className="break-words">
                  {entry.summary}
                </li>
              ))}
            </ol>
          </Section>
        )}
        {full.prompt === null &&
        full.result === null &&
        full.progress === null &&
        full.error === null &&
        full.activity.length === 0 ? (
          <p role="status" className="text-sm text-muted-foreground">
            {finished ? "It left no record of its work." : "Nothing reported yet."}
          </p>
        ) : null}
      </div>
    </section>
  );
}
