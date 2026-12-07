import type { ComponentPropsWithoutRef } from "react";

import { cn } from "~/lib/utils";

import type { ConnectionGlyph, ConnectionTone } from "./connectionPresentation";

// Pastel fill with darker text of the same hue. The foreground tokens are the theme's own
// readable shade of each status colour, so both themes keep their contrast.
const TONE_CLASS: Record<ConnectionTone, string> = {
  neutral: "bg-muted text-muted-foreground",
  info: "bg-info/12 text-info-foreground dark:bg-info/20",
  success: "bg-success/10 text-success-foreground dark:bg-success/20",
  warning: "bg-warning/8 text-warning-foreground dark:bg-warning/20",
  error: "bg-destructive/10 text-destructive-foreground dark:bg-destructive/20",
};

function Glyph({ glyph }: { readonly glyph: ConnectionGlyph }) {
  const common = { className: "size-3 shrink-0", viewBox: "0 0 12 12", "aria-hidden": true };
  switch (glyph) {
    case "not-started":
      return (
        <svg {...common}>
          <circle
            cx="6"
            cy="6"
            r="4.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeDasharray="2.2 1.6"
          />
        </svg>
      );
    case "in-progress":
      return (
        <svg {...common}>
          <circle cx="6" cy="6" r="4.75" fill="none" stroke="currentColor" strokeWidth="1.5" />
          <path d="M6 2.75 A3.25 3.25 0 0 1 6 9.25 Z" fill="currentColor" />
        </svg>
      );
    case "done":
      return (
        <svg {...common}>
          <circle cx="6" cy="6" r="5.5" fill="currentColor" />
          <path
            d="M3.6 6.2 5.2 7.8 8.4 4.4"
            fill="none"
            className="stroke-background"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case "attention":
      return (
        <svg {...common}>
          <path d="M6 1 11.2 10.4H.8Z" fill="currentColor" strokeLinejoin="round" />
          <path
            d="M6 4.6v2.6"
            className="stroke-background"
            strokeWidth="1.3"
            strokeLinecap="round"
          />
          <circle cx="6" cy="8.75" r=".75" className="fill-background" />
        </svg>
      );
    case "ended":
      return (
        <svg {...common}>
          <circle cx="6" cy="6" r="5.5" fill="currentColor" />
          <path
            d="M4.2 4.2 7.8 7.8M7.8 4.2 4.2 7.8"
            className="stroke-background"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
        </svg>
      );
  }
}

/** A status value: soft fill, same-hue text, a small filled glyph on the left. */
export function StatusPill({
  tone,
  glyph,
  label,
  className,
  ...props
}: ComponentPropsWithoutRef<"span"> & {
  readonly tone: ConnectionTone;
  readonly glyph: ConnectionGlyph;
  readonly label: string;
}) {
  return (
    <span
      {...props}
      data-tone={tone}
      className={cn(
        "inline-flex h-5 shrink-0 items-center gap-1 rounded-full ps-1.5 pe-2 text-xs font-medium whitespace-nowrap",
        TONE_CLASS[tone],
        className,
      )}
    >
      <Glyph glyph={glyph} />
      {label}
    </span>
  );
}
