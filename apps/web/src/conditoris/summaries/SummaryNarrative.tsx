/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { NarrativeView, SummaryView } from "@conditoris/client/summaries";
import { RefreshCwIcon } from "lucide-react";

import ChatMarkdown from "~/components/ChatMarkdown";
import { Button } from "~/components/ui/button";
import { Spinner } from "~/components/ui/spinner";

import { describeAge } from "../connectionPresentation";
import { useAction } from "../useAction";

function Narrative({
  narrative,
  now,
  muted = false,
}: {
  readonly narrative: NarrativeView;
  readonly now: number;
  readonly muted?: boolean;
}) {
  const byline = narrative.original
    ? `Written by ${narrative.writtenBy}'s agent ${describeAge(narrative.writtenAt, now)}`
    : `Your refresh, ${describeAge(narrative.writtenAt, now)}. Only you see it.`;
  return (
    <div className="flex flex-col gap-1">
      <ChatMarkdown
        text={narrative.text}
        cwd={undefined}
        lineBreaks
        untrustedLinks
        headingLevelOffset={muted ? 4 : 3}
        className={muted ? "text-muted-foreground" : undefined}
      />
      <span className="text-muted-foreground text-xs">{byline}</span>
    </div>
  );
}

/**
 * The overview prose. The author's is withheld from a viewer who can't see everything it covers,
 * and a refresh writes one from what the viewer can see, with the author's kept beside it.
 */
export function SummaryNarrative({
  view,
  now,
  onRefresh,
}: {
  readonly view: SummaryView;
  readonly now: number;
  readonly onRefresh: () => Promise<unknown>;
}) {
  const action = useAction<"refresh">();
  const refreshing = action.pending === "refresh";
  const error = action.errorFor("refresh");
  const narrative = view.narrative ?? null;
  const original = view.original ?? null;

  return (
    <section
      aria-labelledby="summary-overview"
      aria-busy={refreshing}
      className="flex flex-col gap-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id="summary-overview" className="font-semibold text-base">
          Overview
        </h3>
        <Button
          size="xs"
          variant="ghost-muted"
          disabled={!view.refresh.available || refreshing}
          onClick={() => void action.run("refresh", onRefresh)}
        >
          {refreshing ? <Spinner /> : <RefreshCwIcon />}
          {narrative === null ? "Write one from what I can see" : "Refresh overview"}
        </Button>
      </div>
      {refreshing ? (
        <p role="status" className="text-muted-foreground text-sm">
          Writing a new overview from what you can see now. This takes a few seconds, and the one
          below stays until it's done.
        </p>
      ) : null}
      {view.refresh.available || view.refresh.reason == null ? null : (
        <p className="text-muted-foreground text-xs">Refresh is off: {view.refresh.reason}</p>
      )}
      {error === null ? null : (
        <p role="alert" className="text-destructive-foreground text-sm">
          {error}
        </p>
      )}
      {narrative === null ? (
        <p className="text-muted-foreground text-sm">
          {view.narrativeWithheld ??
            "The author's overview is withheld, because it covers items you can't see."}
        </p>
      ) : (
        <Narrative narrative={narrative} now={now} />
      )}
      {original === null ? null : (
        <div className="flex flex-col gap-1 border-l-2 ps-3">
          <h4 className="font-medium text-muted-foreground text-xs">The author's original</h4>
          <Narrative narrative={original} now={now} muted />
        </div>
      )}
    </section>
  );
}
