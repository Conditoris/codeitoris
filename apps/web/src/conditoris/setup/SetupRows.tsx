/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import { useEffect, useState } from "react";

import { Button } from "~/components/ui/button";
import { Spinner } from "~/components/ui/spinner";
import { ensureLocalApi } from "~/localApi";
import { cn } from "~/lib/utils";

import { StatusPill } from "../StatusPill";
import { useAction } from "../useAction";
import { setupApi } from "./setupApi";
import {
  rowsToDo,
  type SetupAction,
  type SetupRow,
  type SetupRowId,
  type SetupRowStatus,
} from "./setupModel";
import { useSetupStore } from "./setupStore";

// The platform reports a new link within seconds of the browser finishing.
const WAITING_POLL_MS = 3_000;
const IDLE_POLL_MS = 5 * 60_000;

const PILL: Record<
  SetupRowStatus,
  Pick<Parameters<typeof StatusPill>[0], "tone" | "glyph" | "label">
> = {
  done: { tone: "success", glyph: "done", label: "Done" },
  todo: { tone: "neutral", glyph: "not-started", label: "To do" },
  waiting: { tone: "neutral", glyph: "not-started", label: "Next" },
  unavailable: { tone: "neutral", glyph: "not-started", label: "Not available" },
  unknown: { tone: "warning", glyph: "attention", label: "Couldn't check" },
  checking: { tone: "info", glyph: "in-progress", label: "Checking" },
};

function openAction(kind: SetupAction): Promise<void> {
  const url =
    kind === "authorise-app"
      ? setupApi.startAppAuthorisation()
      : setupApi.accountLinksUrl(kind === "link-github" ? "github" : "linear");
  return url.then((href) => ensureLocalApi().shell.openExternal(href));
}

/**
 * Reads the links on a timer and whenever the window gets focus back from the browser. `fast`
 * polls every few seconds, for while the member is finishing a link in the browser.
 */
export function useSetupPolling(enabled: boolean, fast: boolean) {
  const refresh = useSetupStore((state) => state.refresh);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- polls the backend for the member's GitHub and Linear links while signed in.
  useEffect(() => {
    if (!enabled) return;
    void refresh();
    const interval = window.setInterval(
      () => {
        if (document.visibilityState === "visible") void refresh();
      },
      fast ? WAITING_POLL_MS : IDLE_POLL_MS,
    );
    const onFocus = () => void refresh();
    window.addEventListener("focus", onFocus);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", onFocus);
    };
  }, [enabled, fast, refresh]);
}

/**
 * The link rows: each says what it unlocks and has the one button that finishes it in the
 * browser. A row ticks itself when the backend sees the link.
 */
export function SetupRows({
  rows,
  pollFast = false,
}: {
  readonly rows: ReadonlyArray<SetupRow>;
  /** Poll every few seconds from the start, not only once a row's page is open. */
  readonly pollFast?: boolean;
}) {
  const action = useAction<SetupRowId>();
  const [opened, setOpened] = useState<SetupRowId | null>(null);
  useSetupPolling(true, rowsToDo(rows).length > 0 && (pollFast || opened !== null));

  const start = (row: SetupRow) => {
    if (row.action === null) return;
    const kind = row.action.kind;
    void action
      .run(row.id, () => openAction(kind))
      .then((result) => {
        if (result === null) return;
        setOpened(row.id);
      });
  };

  return (
    <ul className="flex flex-col">
      {rows.map((row) => {
        const waitingOnBrowser = opened === row.id && row.status !== "done";
        const error = action.errorFor(row.id);
        return (
          <li
            key={row.id}
            className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 border-t py-3.5 first:border-t-0"
          >
            <div className="flex min-w-0 flex-col gap-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={cn(
                    "font-medium text-sm",
                    (row.status === "waiting" || row.status === "unavailable") &&
                      "text-muted-foreground",
                  )}
                >
                  {row.title}
                </span>
                <StatusPill {...PILL[row.status]} />
              </div>
              <span className="text-muted-foreground text-sm">{row.unlocks}</span>
              {row.detail === null ? null : (
                <span className="text-muted-foreground text-xs">{row.detail}</span>
              )}
              {waitingOnBrowser ? (
                <span className="text-muted-foreground text-xs" aria-live="polite">
                  Finish in your browser. This row ticks itself when it's done.
                </span>
              ) : null}
              {error === null ? null : (
                <span role="alert" className="text-destructive-foreground text-xs">
                  {error}
                </span>
              )}
            </div>
            {row.action === null || row.status === "done" ? null : (
              <Button
                size="sm"
                variant="outline"
                disabled={action.pending !== null}
                onClick={() => start(row)}
              >
                {action.pending === row.id ? <Spinner /> : null}
                {waitingOnBrowser ? "Open again" : row.action.label}
              </Button>
            )}
          </li>
        );
      })}
    </ul>
  );
}
