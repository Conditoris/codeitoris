/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import { ArrowLeftIcon } from "lucide-react";
import type { ReactNode } from "react";

import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "~/components/ui/empty";
import { Input } from "~/components/ui/input";
import { ScrollArea } from "~/components/ui/scroll-area";
import { ToggleGroup, ToggleGroupItem } from "~/components/ui/toggle-group";
import { cn } from "~/lib/utils";

import { ConditorisPageShell, LoadingRows, LoadProblem } from "../ConditorisPageShell";
import type { BackendData } from "../useBackendData";

export interface KnowledgeView<V extends string> {
  readonly value: V;
  readonly label: string;
  readonly count: number | string;
  /** One line under the switch that says what the view lists. */
  readonly about: string;
}

/** The frame of a Knowledge tab: loading, failed and stale states, then the tab itself. */
export function KnowledgeTab<T>({
  area,
  what,
  state,
  onRetry,
  children,
}: {
  readonly area: string;
  readonly what: string;
  readonly state: BackendData<T>;
  readonly onRetry: () => void;
  readonly children: (data: T) => ReactNode;
}) {
  return (
    <ConditorisPageShell area={area} title="Knowledge" tabs="knowledge">
      {state.kind === "loaded" && state.staleBecause === null ? null : (
        <div className="p-5 sm:px-6">
          {state.kind === "loading" ? (
            <LoadingRows />
          ) : (
            <LoadProblem state={state} what={what} onRetry={onRetry} />
          )}
        </div>
      )}
      {state.kind === "loaded" ? children(state.data) : null}
    </ConditorisPageShell>
  );
}

/**
 * Search, views and a list on the left, what is picked on the right. A narrow window has room for
 * one side, so it shows the list until something is `open`.
 */
export function KnowledgeLayout<V extends string>({
  what,
  query,
  onQuery,
  action,
  views,
  view,
  onView,
  list,
  open,
  onBack,
  detail,
  detailLabel,
}: {
  readonly what: string;
  readonly query: string;
  readonly onQuery: (query: string) => void;
  readonly action: ReactNode;
  readonly views: ReadonlyArray<KnowledgeView<V>>;
  readonly view: V;
  readonly onView: (view: V) => void;
  readonly list: ReactNode;
  readonly open: boolean;
  readonly onBack: () => void;
  readonly detail: ReactNode;
  readonly detailLabel: string;
}) {
  return (
    <div className="flex min-h-0 flex-1 border-t">
      <div
        className={cn(
          "flex min-h-0 w-full flex-col lg:w-104 lg:shrink-0 lg:border-r",
          open && "max-lg:hidden",
        )}
      >
        <div className="flex flex-col gap-3 border-b px-4 py-3">
          <div className="flex items-center gap-2">
            <Input
              aria-label={`Search ${what}`}
              type="search"
              size="sm"
              placeholder={`Search ${what}`}
              className="min-w-0 flex-1"
              value={query}
              onChange={(event) => onQuery(event.target.value)}
            />
            {action}
          </div>
          <ToggleGroup
            aria-label="Show"
            value={[view]}
            onValueChange={(next) => {
              const picked = views.find((candidate) => candidate.value === next[0]);
              if (picked !== undefined) onView(picked.value);
            }}
          >
            {views.map((candidate) => (
              <ToggleGroupItem key={candidate.value} value={candidate.value}>
                {candidate.label}{" "}
                <span className="text-muted-foreground tabular-nums">{candidate.count}</span>
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <p className="text-muted-foreground text-xs">
            {views.find((candidate) => candidate.value === view)?.about}
          </p>
        </div>
        <ScrollArea className="min-h-0 flex-1">
          <div className="flex flex-col gap-5 px-2 pt-3 pb-10">{list}</div>
        </ScrollArea>
      </div>
      <section
        aria-label={detailLabel}
        className={cn("flex min-h-0 min-w-0 flex-1 flex-col", !open && "max-lg:hidden")}
      >
        <Button
          size="sm"
          variant="ghost-muted"
          className="mt-2 ml-3 self-start lg:hidden"
          onClick={onBack}
        >
          <ArrowLeftIcon aria-hidden />
          Back to the list
        </Button>
        <ScrollArea className="min-h-0 flex-1">
          <div className="w-full max-w-3xl px-6 pt-5 pb-12 sm:px-8">{detail}</div>
        </ScrollArea>
      </section>
    </div>
  );
}

/** One kind of thing in the list, under its own heading. Renders nothing when it is empty. */
export function KnowledgeGroup({
  title,
  count,
  attention = false,
  children,
}: {
  readonly title: string;
  readonly count: number;
  /** The rows wait on the reader. */
  readonly attention?: boolean;
  readonly children: ReactNode;
}) {
  if (count === 0) return null;
  return (
    <section className="flex flex-col gap-0.5">
      <h3 className="flex items-center gap-2 px-2.5 pb-1 font-semibold text-muted-foreground text-xs">
        <span className="min-w-0 truncate">{title}</span>
        {attention ? (
          <Badge variant="warning">{count}</Badge>
        ) : (
          <span className="font-normal tabular-nums">{count}</span>
        )}
      </h3>
      <ul aria-label={title} className="flex flex-col gap-px">
        {children}
      </ul>
    </section>
  );
}

export function KnowledgeRow({
  title,
  text = null,
  note,
  badge = null,
  selected,
  onSelect,
}: {
  readonly title: string;
  /** A second line that says more than the title. */
  readonly text?: string | null;
  readonly note: string;
  readonly badge?: ReactNode;
  readonly selected: boolean;
  readonly onSelect: () => void;
}) {
  return (
    <li>
      <button
        type="button"
        aria-current={selected ? "true" : undefined}
        onClick={onSelect}
        className={cn(
          "flex w-full cursor-pointer flex-col gap-1 rounded-lg px-2.5 py-2 text-left outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
          selected && "bg-accent",
        )}
      >
        <span className={cn("line-clamp-2 text-sm", text !== null && "font-medium")}>{title}</span>
        {text === null ? null : (
          <span className="line-clamp-1 text-muted-foreground text-xs">{text}</span>
        )}
        <span className="flex w-full items-center justify-between gap-2 text-muted-foreground text-xs">
          <span className="min-w-0 truncate">{note}</span>
          {badge}
        </span>
      </button>
    </li>
  );
}

export function KnowledgeEmpty({
  title,
  description,
}: {
  readonly title: string;
  readonly description: string;
}) {
  return (
    <Empty size="compact" className="min-h-40">
      <EmptyHeader>
        <EmptyTitle>{title}</EmptyTitle>
        <EmptyDescription>{description}</EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}
