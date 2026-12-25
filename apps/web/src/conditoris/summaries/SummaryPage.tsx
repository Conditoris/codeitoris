/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { SummaryView } from "@conditoris/client/summaries";
import { Link, useNavigate } from "@tanstack/react-router";
import * as Schema from "effect/Schema";

import { Button } from "~/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "~/components/ui/empty";
import { ScrollArea } from "~/components/ui/scroll-area";
import { WorkspacePageContainer } from "~/components/WorkspacePageContainer";

import { useNow } from "../board/useNow";
import { CodeitorisApiError } from "../codeitorisApi";
import { ConditorisPageShell, LoadingRows } from "../ConditorisPageShell";
import { describeAge } from "../connectionPresentation";
import { useVisibleInterval } from "../devservers/useVisibleInterval";
import { useBackendData } from "../useBackendData";
import { CopyLinkButton } from "./CopyLinkButton";
import { SummariesProblem } from "./SummariesProblem";
import { summariesApi } from "./summariesApi";
import { SummaryAuthorTools } from "./SummaryAuthorTools";
import { expiryLine, referenceCount } from "./summaryModel";
import { SummaryNarrative } from "./SummaryNarrative";
import { SummaryReferences } from "./SummaryReferences";
import { SummaryStartActions } from "./SummaryStartActions";

// References are pointers resolved on each read, so the page reads again to keep states current.
const LIVE_MS = 60_000;

type Loaded =
  | { readonly kind: "found"; readonly view: SummaryView }
  | { readonly kind: "missing"; readonly message: string };

const isApiError = Schema.is(CodeitorisApiError);

const loadSummary = (id: string): Promise<Loaded> =>
  summariesApi.get(id).then(
    (view): Loaded => ({ kind: "found", view }),
    (error: unknown): Loaded => {
      if (isApiError(error) && error.status === 404) {
        return { kind: "missing", message: error.message };
      }
      throw error;
    },
  );

/** One summary as the viewer may see it, with what they can do from it. */
function SummaryDetail({
  view,
  now,
  onChanged,
  onRefresh,
  onRemoveRef,
  onDeleted,
}: {
  readonly view: SummaryView;
  readonly now: number;
  readonly onChanged: () => void;
  readonly onRefresh: () => Promise<unknown>;
  readonly onRemoveRef: (refId: string) => Promise<unknown>;
  readonly onDeleted: () => void;
}) {
  const expiry = expiryLine(view.expiresAt, now);
  const total = referenceCount(view.groups) + view.hidden;
  return (
    <WorkspacePageContainer className="gap-7">
      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-1">
          <span className="text-muted-foreground text-sm">
            Smart summary · {view.mine ? "yours" : `from ${view.author}`} ·{" "}
            {describeAge(view.createdAt, now)}
            {expiry === null ? "" : ` · ${expiry}`}
          </span>
          <h2 className="break-words font-semibold text-xl">{view.topic}</h2>
        </div>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <SummaryStartActions view={view} />
          <CopyLinkButton link={view.link} topic={view.topic} />
        </div>
        {view.mine ? (
          <SummaryAuthorTools view={view} onChanged={onChanged} onDeleted={onDeleted} />
        ) : null}
      </div>

      <SummaryNarrative view={view} now={now} onRefresh={onRefresh} />

      <section aria-labelledby="summary-references" className="flex flex-col gap-3">
        <div className="flex flex-col gap-0.5">
          <h3 id="summary-references" className="font-semibold text-base">
            What it covers{" "}
            <span className="font-normal text-muted-foreground text-sm">{total}</span>
          </h3>
          <p className="text-muted-foreground text-sm">
            Each item shows its state as of now, not when the summary was made.
          </p>
        </div>
        <SummaryReferences
          groups={view.groups}
          hidden={view.hidden}
          hiddenNote={view.hiddenNote ?? null}
          author={view.author}
          onRemove={view.mine ? onRemoveRef : null}
        />
      </section>
    </WorkspacePageContainer>
  );
}

function Missing({ message }: { readonly message: string }) {
  return (
    <WorkspacePageContainer>
      <Empty className="min-h-60">
        <EmptyHeader>
          <EmptyTitle>This summary isn't here</EmptyTitle>
          <EmptyDescription>
            {message} If someone sent you the link, ask them for a new one.
          </EmptyDescription>
        </EmptyHeader>
        <Button size="sm" variant="outline" render={<Link to="/summaries" />}>
          See all summaries
        </Button>
      </Empty>
    </WorkspacePageContainer>
  );
}

/** The page a summary link opens. */
export function SummaryPage({ summaryId }: { readonly summaryId: string }) {
  const navigate = useNavigate();
  const now = useNow();
  const { state, reload } = useBackendData(summaryId, loadSummary);
  useVisibleInterval(() => void reload(), LIVE_MS);

  return (
    <ConditorisPageShell area="summaries" title="Team" tabs="team">
      <ScrollArea className="min-h-0 flex-1">
        {state.kind === "loading" ? (
          <WorkspacePageContainer>
            <LoadingRows />
          </WorkspacePageContainer>
        ) : state.kind === "failed" ? (
          <WorkspacePageContainer>
            <SummariesProblem state={state} what="summary" onRetry={() => void reload()} />
          </WorkspacePageContainer>
        ) : (
          <>
            {state.staleBecause === null ? null : (
              <div className="mx-auto w-full max-w-4xl px-5 pt-4 sm:px-6">
                <SummariesProblem state={state} what="summary" onRetry={() => void reload()} />
              </div>
            )}
            {state.data.kind === "missing" ? (
              <Missing message={state.data.message} />
            ) : (
              <SummaryDetail
                view={state.data.view}
                now={now}
                onChanged={() => void reload()}
                onRefresh={() => summariesApi.refresh(summaryId).then(reload)}
                onRemoveRef={(refId) => summariesApi.removeRef(summaryId, refId).then(reload)}
                onDeleted={() => void navigate({ to: "/summaries", search: { list: "mine" } })}
              />
            )}
          </>
        )}
      </ScrollArea>
    </ConditorisPageShell>
  );
}
