import "../../index.css";
import "./index";

import { describe, expect, it, vi } from "vite-plus/test";

import { applyThemePalette } from "../../themePalette";
import { contrastRatio, INTERFACE_CONTRAST, srgbOf } from "./contrast";

const root = document.documentElement;

function resolved(variable: string, inside: Element = document.body) {
  const probe = document.createElement("span");
  probe.style.color = `var(${variable})`;
  inside.append(probe);
  const value = getComputedStyle(probe).color;
  probe.remove();
  return value;
}

function isTeal(color: string) {
  const [r, g, b] = srgbOf(color)!;
  return g > r + 0.2 && b > r + 0.15;
}

function isGrey(color: string) {
  const [r, g, b] = srgbOf(color)!;
  return Math.max(r, g, b) - Math.min(r, g, b) < 0.03;
}

function withTheme(theme: string, appearance: "light" | "dark") {
  root.classList.toggle("dark", appearance === "dark");
  applyThemePalette(theme, appearance);
  return {
    [Symbol.dispose]() {
      applyThemePalette("system", "light");
      root.classList.remove("dark");
    },
  };
}

function mountSidebar() {
  const element = document.createElement("div");
  element.setAttribute("data-app-sidebar", "");
  document.body.append(element);
  return { element, [Symbol.dispose]: () => element.remove() };
}

const CASES = ["t3-chat", "grove", "ember"].flatMap((theme) =>
  (["light", "dark"] as const).map((appearance) => [theme, appearance] as const),
);

describe("the Codeitoris look under upstream's themes", () => {
  it.each(CASES)("%s, %s: teal primary, grey sidebar, readable ring", async (theme, mode) => {
    using _theme = withTheme(theme, mode);
    using sidebar = mountSidebar();

    expect(root.dataset.themeId).toBe(theme);
    expect(isTeal(resolved("--primary"))).toBe(true);
    expect(isGrey(resolved("--sidebar", sidebar.element))).toBe(true);
    await vi.waitFor(() => {
      const ring = resolved("--ring");
      for (const surface of ["--background", "--card", "--popover"]) {
        expect(contrastRatio(ring, resolved(surface))).toBeGreaterThanOrEqual(INTERFACE_CONTRAST);
      }
    });
  });

  it("lets a font picked in Appearance win over Geist", () => {
    expect(getComputedStyle(root).getPropertyValue("--font-sans")).toContain("Geist Variable");
    root.style.setProperty("--font-sans", '"Comic Neue", sans-serif');
    expect(getComputedStyle(root).getPropertyValue("--font-sans")).toContain("Comic Neue");
    root.style.removeProperty("--font-sans");
  });
});
