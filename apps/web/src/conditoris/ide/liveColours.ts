import type { LiveMark } from "./liveActivity";

// The themes' readable status shades, so each agent's initial keeps text contrast in both themes.
const AGENT_COLOURS = [
  "var(--info-foreground)",
  "var(--success-foreground)",
  "var(--guest-foreground)",
  "var(--warning-foreground)",
] as const;

export const agentColour = (index: number) => AGENT_COLOURS[index % AGENT_COLOURS.length]!;

/** An agent's colour while it is on the file, greyer the longer ago it left. */
export function markColour(mark: Pick<LiveMark, "colour" | "tone">): string {
  const colour = agentColour(mark.colour);
  switch (mark.tone) {
    case "now":
      return colour;
    case "fresh":
      return `color-mix(in oklab, ${colour} 60%, var(--contrast-muted-foreground))`;
    case "fading":
      return "var(--contrast-muted-foreground)";
  }
}
