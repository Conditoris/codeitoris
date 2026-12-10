/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { SentrySignal } from "@conditoris/client/deploy";
import { useState } from "react";

import { Button } from "~/components/ui/button";
import { ensureLocalApi } from "~/localApi";

import { StatusPill } from "../StatusPill";
import { sentryLine } from "./deployModel";

/** Whether `href` is an https page on Sentry's own domain. */
// TODO(api): a self-hosted Sentry would need its host from the backend. #50
export function isSentryLink(href: string): boolean {
  if (!URL.canParse(href)) return false;
  const url = new URL(href);
  if (url.protocol !== "https:" || url.username !== "" || url.password !== "") return false;
  return url.hostname === "sentry.io" || url.hostname.endsWith(".sentry.io");
}

/** The error signal for a release on one environment, as one pill. Quiet signals show nothing. */
export function SentryPill({ signal }: { readonly signal: SentrySignal | undefined }) {
  const line = signal === undefined ? null : sentryLine(signal);
  if (signal === undefined || line === null) return null;
  return (
    <StatusPill
      tone={signal.spike ? "error" : "warning"}
      glyph="attention"
      label={line}
      title="From Sentry"
    />
  );
}

/** The issues behind an error spike. Titles come from crash text, so they render as plain text. */
export function TopIssues({ signal }: { readonly signal: SentrySignal }) {
  const [error, setError] = useState<string | null>(null);
  if (signal.topIssues.length === 0) return null;
  return (
    <div className="flex flex-col gap-1">
      <ul aria-label="Top Sentry issues" className="flex flex-col gap-1 text-sm">
        {signal.topIssues.map((issue) => (
          <li key={issue.id} className="flex items-baseline justify-between gap-3">
            <span className="min-w-0 break-words">
              {issue.title}{" "}
              <span className="text-muted-foreground text-xs">· {issue.count} events</span>
            </span>
            {isSentryLink(issue.url) ? (
              <Button
                type="button"
                variant="link"
                size="xs"
                onClick={() => {
                  setError(null);
                  ensureLocalApi()
                    .shell.openExternal(issue.url)
                    .catch(() => setError("Couldn't open Sentry."));
                }}
              >
                Open in Sentry
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
      {error === null ? null : (
        <p role="alert" className="text-destructive-foreground text-xs">
          {error}
        </p>
      )}
    </div>
  );
}
