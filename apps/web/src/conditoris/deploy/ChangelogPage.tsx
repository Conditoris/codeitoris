/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { ChangelogDraft } from "@conditoris/client/deploy";
import { Link, useBlocker } from "@tanstack/react-router";
import { CheckIcon, CopyIcon } from "lucide-react";
import { useId, useState } from "react";

import { Button } from "~/components/ui/button";
import { Label } from "~/components/ui/label";
import { ScrollArea } from "~/components/ui/scroll-area";
import { Textarea } from "~/components/ui/textarea";
import { WorkspacePageContainer } from "~/components/WorkspacePageContainer";
import { useCopyToClipboard } from "~/hooks/useCopyToClipboard";

import { useNow } from "../board/useNow";
import { ConditorisPageShell, LoadingRows } from "../ConditorisPageShell";
import { whenLabel } from "../state/statePresentation";
import { SummariesProblem } from "../summaries/SummariesProblem";
import { useAction } from "../useAction";
import { useBackendData } from "../useBackendData";
import { deployApi } from "./deployApi";
import { addChangelogLine } from "./deployModel";
import { Section } from "./DeployOverviewSections";
import { SampleDataNote } from "./DeployPage";

function CopyButton({ text }: { readonly text: string }) {
  const [failed, setFailed] = useState(false);
  const { copyToClipboard, isCopied } = useCopyToClipboard({
    onCopy: () => setFailed(false),
    onError: () => setFailed(true),
  });
  return (
    <span className="inline-flex items-center gap-2">
      <Button type="button" variant="outline" onClick={() => copyToClipboard(text, undefined)}>
        {isCopied ? <CheckIcon /> : <CopyIcon />}
        {isCopied ? "Copied" : "Copy for Discord"}
      </Button>
      <span role="status" className="sr-only">
        {isCopied ? "Changelog copied" : ""}
      </span>
      {failed ? (
        <span role="alert" className="text-destructive-foreground text-xs">
          Couldn't copy. Select the text and copy it yourself.
        </span>
      ) : null}
    </span>
  );
}

function ChangelogEditor({ initial }: { readonly initial: ChangelogDraft }) {
  const ids = useId();
  const now = useNow();
  const [draft, setDraft] = useState(initial);
  const [text, setText] = useState(initial.text);
  const { pending, run, errorFor } = useAction<"save">();
  const changed = text !== draft.text;
  const blocker = useBlocker({
    shouldBlockFn: () => changed,
    enableBeforeUnload: () => changed,
    withResolver: true,
  });

  return (
    <WorkspacePageContainer className="gap-6">
      <div className="flex flex-col gap-1">
        <h2 className="font-semibold text-xl">Changelog for {draft.releaseName}</h2>
        <p className="text-muted-foreground text-sm">
          Drafted from the release's PRs for players. Read every line before you paste it. Mentions
          and links from PR text were removed.
        </p>
      </div>
      <SampleDataNote />
      <form
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          void run("save", () => deployApi.saveChangelog(draft.releaseId, text)).then((saved) => {
            if (saved === null) return;
            setDraft(saved);
            setText(saved.text);
          });
        }}
      >
        <Label htmlFor={`${ids}-text`}>Discord text</Label>
        <Textarea
          id={`${ids}-text`}
          rows={14}
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
        <p className="text-muted-foreground text-xs">
          {draft.editedBy == null
            ? "The agent's draft. Nobody has edited it yet."
            : `Edited by ${draft.editedBy}${draft.editedAt == null ? "" : `, ${whenLabel(draft.editedAt, now)}`}.`}
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={!changed || pending !== null}>
            Save
          </Button>
          <CopyButton text={draft.text} />
        </div>
        {changed ? (
          <p className="text-muted-foreground text-xs">
            Copy gives the saved text. Save first to copy your edits.
          </p>
        ) : null}
        {blocker.status === "blocked" ? (
          <div role="alert" className="flex flex-wrap items-center gap-3 text-sm">
            <span>Your edits aren't saved. Leave anyway?</span>
            <Button type="button" size="sm" variant="outline" onClick={() => blocker.proceed?.()}>
              Leave without saving
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => blocker.reset?.()}>
              Stay
            </Button>
          </div>
        ) : null}
        {errorFor("save") === null ? null : (
          <p role="alert" className="text-destructive-foreground text-sm">
            {errorFor("save")}
          </p>
        )}
      </form>
      {draft.leftOut.length === 0 ? null : (
        <Section id="changelog-left-out" title="Left out as invisible to players">
          <ul className="flex flex-col">
            {draft.leftOut.map((pull) => (
              <li
                key={`${pull.repo}#${pull.number}`}
                className="flex items-center justify-between gap-3 border-b py-2 text-sm"
              >
                <span className="min-w-0">
                  {pull.repo} #{pull.number} {pull.title}
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => setText((current) => addChangelogLine(current, pull.title))}
                >
                  Add a line
                </Button>
              </li>
            ))}
          </ul>
        </Section>
      )}
    </WorkspacePageContainer>
  );
}

/** The players' changelog for a release: edit it, save it, copy it for Discord. See plan 7.8. */
export function ChangelogPage({ releaseId }: { readonly releaseId: string }) {
  const { state, reload } = useBackendData(releaseId, deployApi.changelog);
  return (
    <ConditorisPageShell
      area="deploy"
      title="Changelog"
      actions={
        <Link
          to="/deploy"
          className="text-muted-foreground text-sm underline underline-offset-4 hover:text-foreground"
        >
          Back to Deploy
        </Link>
      }
    >
      <ScrollArea className="min-h-0 flex-1">
        {state.kind === "loaded" ? (
          <ChangelogEditor key={state.data.releaseId} initial={state.data} />
        ) : (
          <WorkspacePageContainer>
            {state.kind === "loading" ? (
              <LoadingRows />
            ) : (
              <SummariesProblem state={state} what="the changelog" onRetry={() => void reload()} />
            )}
          </WorkspacePageContainer>
        )}
      </ScrollArea>
    </ConditorisPageShell>
  );
}
