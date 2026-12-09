/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { CSSProperties } from "react";

import { cn } from "~/lib/utils";

import { type MiniSpan, parseMiniMessage } from "./minimessage";

const GAME_BACKGROUND = "#1f2124";

const styleOf = (span: MiniSpan): CSSProperties => ({
  color: span.kind === "text" ? (span.style.color ?? undefined) : undefined,
  fontWeight: span.style.bold ? 700 : undefined,
  fontStyle: span.style.italic ? "italic" : undefined,
  textDecorationLine:
    [span.style.underlined ? "underline" : "", span.style.strikethrough ? "line-through" : ""]
      .join(" ")
      .trim() || undefined,
});

/**
 * A lang string as the game shows it, on the game's dark chat background so its colours read as
 * they would there. Placeholders stay visible as tokens.
 */
export function MiniMessagePreview({ text }: { readonly text: string }) {
  const spans = parseMiniMessage(text);
  return (
    <p
      aria-label="Preview in game"
      className="whitespace-pre-wrap break-words rounded-md px-3 py-2 font-mono text-xs leading-5 text-white"
      // The game draws chat on near-black in every theme, so its colours are judged against that.
      style={{ background: GAME_BACKGROUND }}
    >
      {spans.map((span, index) =>
        span.kind === "text" ? (
          <span
            // Spans are rebuilt from the same string each render, so their order is stable.
            // oxlint-disable-next-line react/no-array-index-key
            key={index}
            style={styleOf(span)}
            className={cn(span.style.obfuscated && "opacity-60")}
          >
            {span.text}
          </span>
        ) : (
          <span
            // oxlint-disable-next-line react/no-array-index-key -- spans are rebuilt from the same string each render, so their order is stable.
            key={index}
            style={styleOf(span)}
            className={cn(
              "mx-px rounded-sm px-1 text-2xs",
              span.kind === "event"
                ? "bg-white/15 text-white/85"
                : "border border-dashed border-white/50 text-white/90",
            )}
          >
            {span.text}
          </span>
        ),
      )}
    </p>
  );
}
