import type { KeyboardEvent, PointerEvent } from "react";

import { cn } from "~/lib/utils";

const KEY_STEP = 16;

/**
 * A drag handle between two IDE columns, or between the viewer and the drawer. It reports
 * movement in pixels; arrow keys move it in steps.
 */
export function Splitter({
  orientation,
  label,
  value,
  min,
  max,
  onMove,
}: {
  /** `vertical` splits columns, `horizontal` splits rows. */
  readonly orientation: "vertical" | "horizontal";
  readonly label: string;
  readonly value: number;
  readonly min: number;
  readonly max: number;
  readonly onMove: (delta: number) => void;
}) {
  const vertical = orientation === "vertical";
  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    const handle = event.currentTarget;
    handle.setPointerCapture(event.pointerId);
    let last = vertical ? event.clientX : event.clientY;
    const move = (next: globalThis.PointerEvent) => {
      const position = vertical ? next.clientX : next.clientY;
      onMove(position - last);
      last = position;
    };
    const stop = () => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", stop);
      handle.removeEventListener("pointercancel", stop);
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", stop);
    handle.addEventListener("pointercancel", stop);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const back = vertical ? "ArrowLeft" : "ArrowUp";
    const forward = vertical ? "ArrowRight" : "ArrowDown";
    if (event.key !== back && event.key !== forward) return;
    event.preventDefault();
    onMove(event.key === forward ? KEY_STEP : -KEY_STEP);
  };
  return (
    <div
      role="separator"
      aria-label={label}
      aria-orientation={orientation}
      aria-valuenow={Math.round(value)}
      aria-valuemin={min}
      aria-valuemax={max}
      tabIndex={0}
      onPointerDown={onPointerDown}
      onKeyDown={onKeyDown}
      className={cn(
        "group relative z-10 shrink-0 touch-none select-none outline-none",
        vertical ? "-mx-0.5 w-1 cursor-col-resize" : "-my-0.5 h-1 cursor-row-resize",
      )}
    >
      <span
        aria-hidden
        className={cn(
          "pointer-events-none absolute bg-transparent transition-colors group-hover:bg-border group-focus-visible:bg-ring",
          vertical ? "inset-y-0 left-1/2 w-px" : "inset-x-0 top-1/2 h-px",
        )}
      />
    </div>
  );
}
