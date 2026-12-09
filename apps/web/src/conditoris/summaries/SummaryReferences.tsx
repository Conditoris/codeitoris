/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { RefGroupView, RefView } from "@conditoris/client/summaries";
import { LockIcon } from "lucide-react";
import { useState } from "react";

import { Button } from "~/components/ui/button";
import { Spinner } from "~/components/ui/spinner";
import { cn } from "~/lib/utils";

import { isTrustedLink, openTrustedLink } from "../openTrustedLink";
import { StatusPill } from "../StatusPill";
import { useAction } from "../useAction";
import { countLabel, refStatePill, refTitle, shownRefs } from "./summaryModel";

function RefTitle({ item }: { readonly item: RefView }) {
  const [error, setError] = useState<string | null>(null);
  const title = refTitle(item);
  const className = cn(
    "min-w-0 break-words text-sm",
    item.gone === true && "text-muted-foreground",
  );
  if (item.url == null || item.gone === true || !isTrustedLink(item.url)) {
    return <span className={className}>{title}</span>;
  }
  const url = item.url;
  return (
    <span className="flex min-w-0 flex-col">
      <button
        type="button"
        className={cn(
          className,
          "cursor-pointer self-start rounded-sm text-left underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
        )}
        onClick={() =>
          openTrustedLink(url).then(
            () => setError(null),
            (cause: unknown) => setError(cause instanceof Error ? cause.message : String(cause)),
          )
        }
      >
        {title}
      </button>
      {error === null ? null : (
        <span role="alert" className="text-destructive-foreground text-xs">
          {error}
        </span>
      )}
    </span>
  );
}

function RefRow({
  item,
  onRemove,
}: {
  readonly item: RefView;
  readonly onRemove: ((refId: string) => Promise<unknown>) | null;
}) {
  const pill = refStatePill(item);
  const action = useAction<"remove">();
  const secondLine = [item.gone === true ? null : item.detail, item.note]
    .filter((line): line is string => line != null && line.trim() !== "")
    .join(" · ");
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-4 gap-y-0.5 border-t py-2.5 first:border-t-0">
      <span className="flex min-w-0 flex-col gap-0.5">
        <RefTitle item={item} />
        {secondLine === "" ? null : (
          <span className="text-muted-foreground text-xs">{secondLine}</span>
        )}
      </span>
      <span className="flex items-center gap-2">
        {pill === null ? (
          <span className="max-w-56 text-right text-muted-foreground text-xs">{item.state}</span>
        ) : (
          <StatusPill label={pill.label} tone={pill.tone} glyph={pill.glyph} />
        )}
        {onRemove === null ? null : (
          <Button
            size="xs"
            variant="ghost-muted"
            aria-label={`Remove ${refTitle(item)} from the summary`}
            disabled={action.pending !== null}
            onClick={() => void action.run("remove", () => onRemove(item.id))}
          >
            {action.pending === "remove" ? <Spinner /> : null}
            Remove
          </Button>
        )}
      </span>
      {action.errorFor("remove") === null ? null : (
        <span role="alert" className="col-span-2 text-destructive-foreground text-xs">
          {action.errorFor("remove")}
        </span>
      )}
    </li>
  );
}

function RefGroup({
  group,
  onRemove,
}: {
  readonly group: RefGroupView;
  readonly onRemove: ((refId: string) => Promise<unknown>) | null;
}) {
  const [expanded, setExpanded] = useState(false);
  const { shown, more } = shownRefs(group.items, expanded);
  const headingId = `summary-group-${group.kind}`;
  return (
    <section aria-labelledby={headingId} className="flex flex-col">
      <h4 id={headingId} className="font-medium text-muted-foreground text-sm">
        {group.label} <span className="font-normal">{group.items.length}</span>
      </h4>
      <ul>
        {shown.map((item) => (
          <RefRow key={item.id} item={item} onRemove={onRemove} />
        ))}
      </ul>
      {more === 0 ? null : (
        <Button
          size="xs"
          variant="ghost-muted"
          className="self-start"
          onClick={() => setExpanded(true)}
        >
          Show {countLabel(more, "more", "more")}
        </Button>
      )}
    </section>
  );
}

/**
 * The summary's references, grouped by kind, each with its state as of now. Items the viewer
 * cannot see are only counted.
 */
export function SummaryReferences({
  groups,
  hidden,
  hiddenNote,
  author,
  onRemove,
}: {
  readonly groups: ReadonlyArray<RefGroupView>;
  readonly hidden: number;
  readonly hiddenNote: string | null;
  readonly author: string;
  /** Set for the author, who can drop references. */
  readonly onRemove: ((refId: string) => Promise<unknown>) | null;
}) {
  if (groups.length === 0 && hidden === 0) {
    return (
      <p className="text-muted-foreground text-sm">
        Every reference was removed, so there is nothing left to show.
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-5">
      {groups.length === 0 ? (
        <p className="text-sm">
          You don't have access to any of the {countLabel(hidden, "item", "items")} in this summary.
          Ask {author} or an admin of the network for access, and they show here when you have it.
        </p>
      ) : (
        groups.map((group) => <RefGroup key={group.kind} group={group} onRemove={onRemove} />)
      )}
      {hidden === 0 || groups.length === 0 ? null : (
        <p className="flex items-center gap-1.5 text-muted-foreground text-sm">
          <LockIcon aria-hidden="true" className="size-3.5" />
          {hiddenNote ??
            countLabel(hidden, "item you don't have access to", "items you don't have access to")}
        </p>
      )}
    </div>
  );
}
