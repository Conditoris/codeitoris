/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { ChangeKind, ChangeView, PipelineNetwork } from "@conditoris/client/pipeline";
import { ChevronDownIcon, ChevronUpIcon } from "lucide-react";
import { useId, useState } from "react";

import { Badge } from "~/components/ui/badge";
import { Checkbox } from "~/components/ui/checkbox";
import { cn } from "~/lib/utils";

import {
  type ChangeColumn,
  type ChangeSort,
  networkCell,
  nextSort,
  sortChanges,
} from "./pipelineModel";

const COLUMNS: ReadonlyArray<{ readonly id: ChangeColumn; readonly label: string }> = [
  { id: "title", label: "Change" },
  { id: "kind", label: "Type" },
  { id: "servers", label: "Server" },
  { id: "networks", label: "Network" },
  { id: "author", label: "Made by" },
];

const KIND: Record<
  ChangeKind,
  { readonly variant: "success" | "info" | "secondary"; readonly label: string }
> = {
  feature: { variant: "success", label: "Feature" },
  fix: { variant: "info", label: "Fix" },
  chore: { variant: "secondary", label: "Chore" },
};

// Three tables share a laptop's width, which leaves no room for five columns in a row. A narrow
// table puts the title on a line of its own, with the other four columns under it.
const ROW =
  "grid grid-cols-[1.5rem_4rem_minmax(0,1fr)_minmax(0,0.8fr)_minmax(0,0.9fr)] gap-x-2.5 gap-y-1 @lg:grid-cols-[1.5rem_minmax(0,1fr)_4rem_6rem_5rem_6rem]";
const PLAIN_ROW =
  "grid grid-cols-[4rem_minmax(0,1fr)_minmax(0,0.8fr)_minmax(0,0.9fr)] gap-x-2.5 gap-y-1 @lg:grid-cols-[minmax(0,1fr)_4rem_6rem_5rem_6rem]";
const TITLE = "col-span-4 @lg:col-span-1";
const AFTER_CHECKBOX = "col-start-2 @lg:col-start-auto";

function HeaderCell({
  column,
  sort,
  onSort,
  className,
}: {
  readonly column: (typeof COLUMNS)[number];
  readonly sort: ChangeSort;
  readonly onSort: (column: ChangeColumn) => void;
  readonly className?: string | undefined;
}) {
  const active = sort.column === column.id;
  const Arrow = sort.descending ? ChevronDownIcon : ChevronUpIcon;
  return (
    <th
      role="columnheader"
      scope="col"
      aria-sort={active ? (sort.descending ? "descending" : "ascending") : "none"}
      className={cn("text-start font-medium text-xs", className)}
    >
      <button
        type="button"
        className={cn(
          "inline-flex h-7 cursor-pointer items-center gap-1 whitespace-nowrap rounded-sm outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
          active ? "text-foreground" : "text-muted-foreground",
        )}
        onClick={() => onSort(column.id)}
      >
        {column.label}
        {active ? <Arrow aria-hidden="true" className="size-3" /> : null}
      </button>
    </th>
  );
}

const CELL = "min-w-0 break-words text-muted-foreground text-xs leading-5";

function ChangeRow({
  change,
  network,
  checkboxes,
  pickable,
  picked,
  onPick,
}: {
  readonly change: ChangeView;
  readonly network: string;
  /** Whether the table has a checkbox column at all. */
  readonly checkboxes: boolean;
  readonly pickable: boolean;
  readonly picked: boolean;
  readonly onPick: (bundle: string) => void;
}) {
  const id = useId();
  return (
    <tr
      role="row"
      data-picked={picked || undefined}
      className={cn(
        // Off-screen rows skip layout and paint, so a few hundred of them still scroll well.
        "border-t py-2.5 [contain-intrinsic-size:auto_2.75rem] [content-visibility:auto] data-picked:bg-primary/7",
        checkboxes ? ROW : PLAIN_ROW,
      )}
    >
      {checkboxes ? (
        <td role="cell" className="flex h-5 items-center ps-1">
          {pickable ? (
            <Checkbox id={id} checked={picked} onCheckedChange={() => onPick(change.bundle)} />
          ) : null}
        </td>
      ) : null}
      <td role="cell" className={cn(TITLE, "min-w-0 break-words text-sm leading-5")}>
        {pickable ? (
          <label htmlFor={id} className="cursor-pointer font-medium">
            {change.title}
          </label>
        ) : (
          <span className="font-medium">{change.title}</span>
        )}
      </td>
      <td role="cell" className={cn("leading-5", checkboxes && AFTER_CHECKBOX)}>
        <Badge variant={KIND[change.kind].variant}>{KIND[change.kind].label}</Badge>
      </td>
      <td role="cell" className={CELL}>
        {change.servers}
      </td>
      <td role="cell" className={CELL}>
        {network}
      </td>
      <td role="cell" className={CELL}>
        {change.author}
      </td>
    </tr>
  );
}

export interface Picking {
  readonly picked: ReadonlyArray<string>;
  /** Bundles the viewer may move from here. The others have no checkbox. */
  readonly movable: ReadonlyArray<string>;
  readonly onPick: (bundle: string) => void;
}

/** One stage's changes, sorted on its own. `picking` is null where the viewer can't move any. */
export function ChangeTable({
  title,
  line,
  changes,
  networks,
  picking,
}: {
  readonly title: string;
  readonly line: string;
  readonly changes: ReadonlyArray<ChangeView>;
  readonly networks: ReadonlyArray<PipelineNetwork>;
  readonly picking: Picking | null;
}) {
  const heading = useId();
  const [sort, setSort] = useState<ChangeSort>({ column: "kind", descending: false });
  const checkboxes = picking !== null;
  const onSort = (column: ChangeColumn) => setSort((current) => nextSort(current, column));
  return (
    <section
      aria-labelledby={heading}
      className="@container flex min-w-0 flex-[1_1_21rem] flex-col gap-2"
    >
      <div className="flex items-baseline gap-2.5">
        <h2 id={heading} className="font-semibold text-base">
          {title}
        </h2>
        <span className="text-muted-foreground text-xs">{line}</span>
      </div>
      {changes.length === 0 ? (
        <p className="text-muted-foreground text-sm">Nothing here.</p>
      ) : (
        // The grid layout drops the elements' own table roles, so they are written out.
        <table role="table" aria-labelledby={heading} className="block">
          <thead role="rowgroup" className="block">
            <tr role="row" className={cn(checkboxes ? ROW : PLAIN_ROW, "gap-y-0")}>
              {checkboxes ? <td role="cell" /> : null}
              {COLUMNS.map((column) => (
                <HeaderCell
                  key={column.id}
                  column={column}
                  sort={sort}
                  onSort={onSort}
                  className={
                    column.id === "title"
                      ? TITLE
                      : checkboxes && column.id === "kind"
                        ? AFTER_CHECKBOX
                        : undefined
                  }
                />
              ))}
            </tr>
          </thead>
          <tbody role="rowgroup" className="block border-b">
            {sortChanges(changes, sort, networks).map((change) => (
              <ChangeRow
                key={change.id}
                change={change}
                network={networkCell(networks, change.networks)}
                checkboxes={checkboxes}
                pickable={picking?.movable.includes(change.bundle) ?? false}
                picked={picking?.picked.includes(change.bundle) ?? false}
                onPick={picking?.onPick ?? noPick}
              />
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

const noPick = () => undefined;
