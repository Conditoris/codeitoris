import { type ReactNode, useEffect, useRef, useState } from "react";

import { observeResize } from "~/lib/observeResize";
import { cn } from "~/lib/utils";

import { AskButton, AskField } from "./ask/AskField";
import { useCodeitorisStatusStore } from "./codeitorisStatusStore";
import { OpenInIdeButton } from "./ide/OpenInIdeButton";

// Below this the title and a centred field wide enough to type in don't fit side by side.
const ASK_FIELD_MIN_HEADER_PX = 640;

/**
 * Lays out a page header: the page's own content on the left, the ask bar in the middle. The sides
 * share the leftover width evenly, which is what centres the bar. Without room for it, or signed
 * out, the page's content keeps the whole row.
 */
export function HeaderActions({
  children,
  truncates = false,
  reserveNativeControls = false,
}: {
  readonly children?: ReactNode;
  /** The content shortens itself to fit. Otherwise it keeps its width and pushes the bar aside. */
  readonly truncates?: boolean;
  /** The header keeps its right edge clear for the window's own buttons. */
  readonly reserveNativeControls?: boolean;
}) {
  const signedIn = useCodeitorisStatusStore((state) => state.status?.account.state === "signed-in");
  const ref = useRef<HTMLDivElement>(null);
  const [fitsField, setFitsField] = useState(false);
  const centred = signedIn && fitsField;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- measures the header, whose width follows the sidebar and panels rather than the window.
  useEffect(() => {
    const header = ref.current?.parentElement;
    if (!header) return;
    return observeResize(header, ([entry]) => {
      if (entry) setFitsField(entry.contentRect.width >= ASK_FIELD_MIN_HEADER_PX);
    });
  }, []);

  return (
    <>
      <div
        ref={ref}
        className={cn(
          "flex flex-1 basis-0 items-center gap-3",
          centred && !truncates ? "min-w-min" : "min-w-0",
        )}
      >
        {children}
        <OpenInIdeButton />
      </div>
      {centred ? (
        <>
          <AskField />
          {/* Reaches under the window's buttons, so the bar centres on the header, not on what they leave. */}
          <div
            aria-hidden
            className={cn(
              "pointer-events-none flex-1 basis-0",
              reserveNativeControls && "wco:-mr-(--workspace-native-controls-inset)",
            )}
          />
        </>
      ) : signedIn ? (
        <AskButton />
      ) : null}
    </>
  );
}
