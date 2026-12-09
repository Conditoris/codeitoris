import "culori/css";
import { converter, parse } from "culori/fn";

const toRgb = converter("rgb");

/** WCAG 2 AA: text needs 4.5:1, focus rings and other interface parts 3:1. */
export const TEXT_CONTRAST = 4.5;
export const INTERFACE_CONTRAST = 3;

/** Any CSS colour as sRGB channels from 0 to 1, or null when it does not parse. */
export function srgbOf(color: string): readonly [number, number, number] | null {
  const parsed = parse(color.trim());
  if (parsed === undefined) return null;
  const rgb = toRgb(parsed);
  const clamp = (channel: number) => Math.min(1, Math.max(0, channel));
  return [clamp(rgb.r), clamp(rgb.g), clamp(rgb.b)];
}

function luminance([r, g, b]: readonly [number, number, number]) {
  const linear = (channel: number) =>
    channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

export function contrastRatio(a: string, b: string): number | null {
  const first = srgbOf(a);
  const second = srgbOf(b);
  if (first === null || second === null) return null;
  const [light, dark] = [luminance(first), luminance(second)].toSorted((x, y) => y - x);
  return (light! + 0.05) / (dark! + 0.05);
}

/**
 * The first colour of `scale` that reaches `minimum` against every surface, or null when none
 * does. Surfaces that do not parse are skipped.
 */
export function firstReadableStep(
  scale: ReadonlyArray<string>,
  surfaces: ReadonlyArray<string>,
  minimum: number,
): string | null {
  return (
    scale.find((step) =>
      surfaces.every((surface) => (contrastRatio(step, surface) ?? Infinity) >= minimum),
    ) ?? null
  );
}
