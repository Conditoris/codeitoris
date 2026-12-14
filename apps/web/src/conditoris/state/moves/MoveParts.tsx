import type { MoveStep } from "@conditoris/client/pipeline";
import type { ReactNode } from "react";

import { StatusPill } from "../../StatusPill";
import { textKeys } from "./moveModel";

export function Heading({ children }: { readonly children: ReactNode }) {
  return <h3 className="font-medium text-muted-foreground text-xs">{children}</h3>;
}

/** Numbered steps, with a pill each once the move has started. */
export function StepList({
  label,
  steps,
  pill,
  note,
}: {
  readonly label: string;
  readonly steps: ReadonlyArray<MoveStep>;
  readonly pill?: (index: number) => Parameters<typeof StatusPill>[0] | null;
  readonly note: (step: MoveStep) => string;
}) {
  return (
    <ol aria-label={label} className="flex flex-col border-b">
      {textKeys(steps, (step) => step.name).map(({ key, item: step }, index) => {
        const shown = pill?.(index) ?? null;
        return (
          <li key={key} className="flex items-center gap-3 border-t py-1.5 text-sm">
            <span className="w-4 shrink-0 text-muted-foreground tabular-nums">{index + 1}</span>
            <span className="min-w-0">{step.name}</span>
            <span className="min-w-0 flex-1 text-end text-muted-foreground text-xs">
              {note(step)}
            </span>
            {shown === null ? null : <StatusPill {...shown} />}
          </li>
        );
      })}
    </ol>
  );
}

export function Refusal({ text }: { readonly text: string | null }) {
  if (text === null) return null;
  return (
    <p role="alert" className="text-destructive-foreground text-sm">
      {text}
    </p>
  );
}
