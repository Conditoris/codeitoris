/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import { TriangleAlertIcon } from "lucide-react";
import { type ReactNode, useState } from "react";

import { Button } from "~/components/ui/button";

import { whenLabel } from "../state/statePresentation";
import { ANSWER_FIELDS, clockOf, endedLine, reportForm, shortSha } from "./devServerModel";
import type { StateReport } from "./devServerSchemas";

// Newest reports matter most; older ones stay one click away.
const SHOWN_REPORTS = 3;
const SHOWN_ITEMS = 8;

function Warning({ children }: { readonly children: ReactNode }) {
  return (
    <p className="flex items-start gap-2 text-sm">
      <TriangleAlertIcon
        aria-hidden="true"
        className="mt-0.5 size-4 shrink-0 text-warning-foreground"
      />
      <span>{children}</span>
    </p>
  );
}

/** A list that shows its first few items and folds the rest. */
export function FoldedList({
  label,
  items,
  mono = false,
}: {
  readonly label: string;
  readonly items: ReadonlyArray<string>;
  readonly mono?: boolean;
}) {
  const [all, setAll] = useState(false);
  if (items.length === 0) return null;
  const shown = all ? items : items.slice(0, SHOWN_ITEMS);
  return (
    <div className="flex flex-col gap-1">
      <span className="text-muted-foreground text-xs">
        {label} · {items.length}
      </span>
      <ul className={mono ? "font-mono text-xs" : "text-sm"}>
        {shown.map((item, index) => (
          // oxlint-disable-next-line react/no-array-index-key -- the same command can run twice in one lease.
          <li key={`${index}:${item}`} className="break-all py-0.5">
            {item}
          </li>
        ))}
      </ul>
      {items.length > shown.length ? (
        <Button size="xs" variant="ghost-muted" className="self-start" onClick={() => setAll(true)}>
          Show {items.length - shown.length} more
        </Button>
      ) : null}
    </div>
  );
}

function Answers({ report }: { readonly report: StateReport }) {
  const answers = report.answers ?? {};
  return (
    <dl className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm">
      {ANSWER_FIELDS.map(({ key, label }) => {
        const text = answers[key]?.trim() ?? "";
        return (
          <div key={key} className="contents">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className={text === "" ? "text-muted-foreground" : "whitespace-pre-wrap"}>
              {text === "" ? "Nothing reported" : text}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

function Report({ report, now }: { readonly report: StateReport; readonly now: number }) {
  const form = reportForm(report);
  if (form === "reset") {
    return (
      <li className="flex flex-col gap-0.5 border-t py-3 text-sm">
        <span className="font-medium">Reset to its tracked image by {report.memberName}</span>
        <span className="text-muted-foreground text-xs">
          {whenLabel(report.endedAt, now)}. Nothing older is on the server.
        </span>
      </li>
    );
  }
  return (
    <li className="flex flex-col gap-2.5 border-t py-3">
      <div className="flex flex-col gap-0.5">
        <span className="font-medium text-sm">
          {report.memberName} · {report.purpose.trim() === "" ? "no purpose given" : report.purpose}
        </span>
        <span className="text-muted-foreground text-xs">
          {whenLabel(report.startedAt, now)} to {clockOf(report.endedAt)}, {endedLine(report.how)}
        </span>
      </div>
      {form === "missing" ? (
        <Warning>
          No form.{" "}
          {report.lastSeenAt == null
            ? "What changed is unknown"
            : `Its session was last seen at ${clockOf(report.lastSeenAt)}, so what changed after that is unknown`}{" "}
          beyond the files and commands below.
        </Warning>
      ) : form === "nothing" ? (
        <p className="text-muted-foreground text-sm">The form reports no changes.</p>
      ) : (
        <Answers report={report} />
      )}
      {(report.flags ?? []).map((flag) => (
        <Warning key={flag}>{flag}</Warning>
      ))}
      <FoldedList
        label="Mode changes"
        items={(report.conversions ?? []).map((entry) => `${entry.text} at ${clockOf(entry.at)}`)}
      />
      <FoldedList
        label="Files uploaded"
        mono
        items={(report.uploads ?? []).map((file) => `${file.path}  ${shortSha(file.sha256)}`)}
      />
      <FoldedList label="Files deleted" mono items={report.deleted ?? []} />
      <FoldedList
        label="Console commands"
        mono
        items={(report.commands ?? []).map((entry) => entry.text)}
      />
    </li>
  );
}

/**
 * What earlier leases left on a server, newest first, back to its last reset. The next session
 * reads the same before it changes anything.
 */
export function StateReports({
  reports,
  now,
}: {
  readonly reports: ReadonlyArray<StateReport>;
  readonly now: number;
}) {
  const [all, setAll] = useState(false);
  if (reports.length === 0) {
    return (
      <p className="text-muted-foreground text-sm">
        No lease has left a report yet, so what's on it is unknown beyond what the panel shows.
      </p>
    );
  }
  const shown = all ? reports : reports.slice(0, SHOWN_REPORTS);
  return (
    <div className="flex flex-col">
      <ul aria-label="State reports" className="border-b">
        {shown.map((report) => (
          <Report key={report.id} report={report} now={now} />
        ))}
      </ul>
      {reports.length > shown.length ? (
        <Button
          size="xs"
          variant="ghost-muted"
          className="mt-2 self-start"
          onClick={() => setAll(true)}
        >
          Show {reports.length - shown.length} older{" "}
          {reports.length - shown.length === 1 ? "report" : "reports"}
        </Button>
      ) : null}
    </div>
  );
}
