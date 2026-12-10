/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { SentrySignal } from "@conditoris/client/deploy";
import { useState } from "react";

import { Button } from "~/components/ui/button";
import { ensureLocalApi } from "~/localApi";

import { StatusPill } from "../StatusPill";
import { sentryLine } from "./deployModel";

/** Whether `href` is an https page on the configured Sentry, by exact origin. No base, no links. */
export function isSentryLink(href: string, base: string | null | undefined): boolean {
  if (base == null || !URL.canParse(href) || !URL.canParse(base)) return false;
  const url = new URL(href);
  if (url.protocol !== "https:" || url.username !== "" || url.password !== "") return false;
  return url.origin === new URL(base).origin;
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
export function TopIssues({
  signal,
  sentryBaseUrl,
}: {
  readonly signal: SentrySignal;
  readonly sentryBaseUrl: string | null | undefined;
}) {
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
            {isSentryLink(issue.url, sentryBaseUrl) ? (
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
