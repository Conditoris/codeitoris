/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { ChangelogView } from "@conditoris/client/deploy";
import { Link, useBlocker } from "@tanstack/react-router";
import { CheckIcon, CopyIcon } from "lucide-react";
import { useId, useState } from "react";

import { Button } from "~/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "~/components/ui/empty";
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
import { ReleaseChecks } from "./ReleaseChecks";
import { loadCanDeploy, loadChangelog } from "./releaseContent";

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

interface ReleaseKey {
  readonly network: string;
  readonly releaseId: string;
}

function ChangelogEditor({
  releaseId,
  initial,
}: {
  readonly releaseId: string;
  readonly initial: ChangelogView;
}) {
  const ids = useId();
  const now = useNow();
  const [saved, setSaved] = useState(initial);
  const [text, setText] = useState(initial.copyText);
  const { pending, run, errorFor } = useAction<"save">();
  const changed = text !== saved.copyText;
  const blocker = useBlocker({
    shouldBlockFn: () => changed,
    enableBeforeUnload: () => changed,
    withResolver: true,
  });

  return (
    <>
      <form
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          void run("save", () => deployApi.saveChangelog(releaseId, text)).then((next) => {
            if (next === null) return;
            setSaved(next);
            setText(next.copyText);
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
          {saved.editedBy == null
            ? "The agent's draft. Nobody has edited it yet. Saving blank text goes back to the draft."
            : `Edited by ${saved.editedBy}${saved.editedAt == null ? "" : `, ${whenLabel(saved.editedAt, now)}`}. Saving blank text goes back to the draft.`}
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={!changed || pending !== null}>
            Save
          </Button>
          <CopyButton text={saved.copyText} />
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
      {saved.leftOut.length === 0 ? null : (
        <Section id="changelog-left-out" title="Left out as invisible to players">
          <ul className="flex flex-col">
            {saved.leftOut.map((pull) => (
              <li
                key={pull.pull}
                className="flex items-center justify-between gap-3 border-b py-2 text-sm"
              >
                <span className="flex min-w-0 flex-col">
                  <span>
                    {pull.pull} {pull.title}
                  </span>
                  <span className="text-muted-foreground text-xs">{pull.reason}</span>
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
    </>
  );
}

function NoDraft({
  network,
  releaseId,
  onDrafted,
}: ReleaseKey & { readonly onDrafted: () => void }) {
  const { state: canDeploy } = useBackendData(network, loadCanDeploy);
  const { pending, run, errorFor } = useAction<"draft">();
  return (
    <Empty size="compact" className="min-h-40">
      <EmptyHeader>
        <EmptyTitle>No changelog yet</EmptyTitle>
        <EmptyDescription>
          Codeitoris drafts one from the release's PRs, then you edit and copy it here.
        </EmptyDescription>
      </EmptyHeader>
      {canDeploy.kind === "loaded" && canDeploy.data ? (
        <div className="flex flex-col items-center gap-2">
          <Button
            type="button"
            disabled={pending !== null}
            onClick={() =>
              void run("draft", () => deployApi.draftChangelog(releaseId)).then((drafted) => {
                if (drafted !== null) onDrafted();
              })
            }
          >
            Draft the changelog
          </Button>
          {errorFor("draft") === null ? null : (
            <p role="alert" className="text-destructive-foreground text-sm">
              {errorFor("draft")}
            </p>
          )}
        </div>
      ) : null}
    </Empty>
  );
}

/** The players' changelog for a release: edit it, save it, copy it for Discord. See plan 7.8. */
function NoNetwork() {
  return (
    <WorkspacePageContainer>
      <Empty size="compact" className="min-h-40">
        <EmptyHeader>
          <EmptyTitle>No network in the link</EmptyTitle>
          <EmptyDescription>
            This changelog link doesn't say which network the release belongs to. Open it again from
            the Deploy tab.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    </WorkspacePageContainer>
  );
}

function ChangelogContent({ network, releaseId }: ReleaseKey) {
  const { state, reload } = useBackendData(releaseId, loadChangelog);
  if (state.kind !== "loaded") {
    return (
      <WorkspacePageContainer>
        {state.kind === "loading" ? (
          <LoadingRows />
        ) : (
          <SummariesProblem state={state} what="the changelog" onRetry={() => void reload()} />
        )}
      </WorkspacePageContainer>
    );
  }
  return (
    <WorkspacePageContainer className="gap-6">
      <div className="flex flex-col gap-1">
        <h2 className="font-semibold text-xl">
          {state.data === null ? "Changelog" : `Changelog for ${state.data.name}`}
        </h2>
        <p className="text-muted-foreground text-sm">
          Drafted from the release's PRs for players. Read every line before you paste it. Mentions
          and links from PR text were removed.
        </p>
      </div>
      <SampleDataNote />
      {state.staleBecause === null ? null : (
        <SummariesProblem state={state} what="the changelog" onRetry={() => void reload()} />
      )}
      {state.data === null ? (
        <NoDraft network={network} releaseId={releaseId} onDrafted={() => void reload()} />
      ) : (
        <ChangelogEditor releaseId={releaseId} initial={state.data} />
      )}
      <ReleaseChecks network={network} releaseId={releaseId} />
    </WorkspacePageContainer>
  );
}

/**
 * The players' changelog for a release: edit it, save it, copy it for Discord. See plan 7.8. A
 * link without a network asks the backend nothing.
 */
export function ChangelogPage({ network, releaseId }: ReleaseKey) {
  return (
    <ConditorisPageShell
      area="deploy"
      title="Changelog"
      actions={
        <Link
          to="/deploy"
          search={network === "" ? {} : { network }}
          className="text-muted-foreground text-sm underline underline-offset-4 hover:text-foreground"
        >
          Back to Deploy
        </Link>
      }
    >
      <ScrollArea className="min-h-0 flex-1">
        {network === "" ? (
          <NoNetwork />
        ) : (
          <ChangelogContent network={network} releaseId={releaseId} />
        )}
      </ScrollArea>
    </ConditorisPageShell>
  );
}
