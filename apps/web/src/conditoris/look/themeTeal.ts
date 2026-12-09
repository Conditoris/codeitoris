import { firstReadableStep, INTERFACE_CONTRAST } from "./contrast";

const SCALE = [1, 2, 3, 4, 5].map((step) => `--codeitoris-teal-${step}`);
// The ring sits on these, and a theme picks all of them.
const SURFACES = ["--background", "--card", "--popover"];
const RING = "--ring";

/** The value a custom property resolves to as a colour on `root`. */
function resolvedColor(root: HTMLElement, probe: HTMLElement, variable: string) {
  probe.style.color = `var(${variable})`;
  return getComputedStyle(probe).color;
}

/**
 * Under a theme picked in Appearance the page background is the theme's, so the stylesheet's
 * teal ring may not reach 3:1 on it. This picks the first teal step that does, starting from
 * the stylesheet's own ring, and falls back to the theme's text colour.
 */
function applyRingStep(root: HTMLElement) {
  const themed = (root.dataset.themeId ?? "") !== "";
  if (!themed) {
    if (root.style.getPropertyValue(RING) !== "") root.style.removeProperty(RING);
    return;
  }
  const probe = document.createElement("span");
  probe.hidden = true;
  root.append(probe);
  try {
    const resolve = (variable: string) => resolvedColor(root, probe, variable);
    const scale = [resolve("--codeitoris-ring"), ...SCALE.map(resolve)];
    const surfaces = SURFACES.map(resolve);
    const step = firstReadableStep(scale, surfaces, INTERFACE_CONTRAST) ?? resolve("--foreground");
    if (root.style.getPropertyValue(RING) !== step) root.style.setProperty(RING, step);
  } finally {
    probe.remove();
  }
}

/** Keeps the ring readable as themes and light or dark mode change. Returns a stop function. */
export function followThemeRing(root: HTMLElement = document.documentElement): () => void {
  // The app entry also boots in Node unit tests, with no DOM to watch.
  if (typeof MutationObserver === "undefined") return () => {};
  let pending = 0;
  const schedule = () => {
    if (pending !== 0) return;
    pending = requestAnimationFrame(() => {
      pending = 0;
      applyRingStep(root);
    });
  };
  // Themes write their inputs as inline styles on the root, so `style` is watched too. Writing
  // the ring there triggers one more pass, which finds the same step and writes nothing.
  const observer = new MutationObserver(schedule);
  observer.observe(root, {
    attributes: true,
    attributeFilter: ["class", "data-theme-id", "style"],
  });
  applyRingStep(root);
  return () => {
    observer.disconnect();
    cancelAnimationFrame(pending);
  };
}
