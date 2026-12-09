// @effect-diagnostics nodeBuiltinImport:off - reads the stylesheet it measures.
import * as NodeFS from "node:fs";

import { describe, expect, it } from "vite-plus/test";

import { contrastRatio, firstReadableStep, INTERFACE_CONTRAST, TEXT_CONTRAST } from "./contrast";

const css = NodeFS.readFileSync(new URL("./codeitoris.css", import.meta.url), "utf8");

function block(selector: string): Record<string, string> {
  const start = css.indexOf(`${selector} {`);
  if (start === -1) throw new Error(`No ${selector} block`);
  const body = css.slice(start, css.indexOf("}", start));
  return Object.fromEntries(
    [...body.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(([, name, value]) => [name, value!.trim()]),
  );
}

const light = block(":root:root:root");
const dark = { ...light, ...block(":root:root:root.dark") };

// Upstream's default theme owns these surfaces. Values as index.css resolves them.
const SURFACES = {
  light: { background: "oklch(99.2% 0 0)", card: "#ffffff", popover: "#ffffff" },
  dark: { background: "#000000", card: "#111111", popover: "#111111" },
};

type Pair = readonly [what: string, foreground: string, background: string, minimum: number];

function pairs(tokens: Record<string, string>, surfaces: Record<string, string>): Pair[] {
  const token = (name: string) => {
    const value = tokens[name];
    if (value === undefined) throw new Error(`${name} is not set`);
    return value;
  };
  return [
    ["primary text", token("--primary-foreground"), token("--primary"), TEXT_CONTRAST],
    [
      "message action text",
      token("--message-action-foreground"),
      token("--message-action"),
      TEXT_CONTRAST,
    ],
    [
      "message action hover text",
      token("--message-action-foreground"),
      token("--message-action-hover"),
      TEXT_CONTRAST,
    ],
    ["sidebar text", token("--sidebar-foreground"), token("--sidebar"), TEXT_CONTRAST],
    ["sidebar muted text", token("--sidebar-muted-foreground"), token("--sidebar"), TEXT_CONTRAST],
    [
      "sidebar active row",
      token("--sidebar-foreground"),
      token("--sidebar-row-active"),
      TEXT_CONTRAST,
    ],
    [
      "sidebar hovered row",
      token("--sidebar-foreground"),
      token("--sidebar-row-hover"),
      TEXT_CONTRAST,
    ],
    ["focus ring on sidebar", token("--ring"), token("--sidebar"), INTERFACE_CONTRAST],
    ...Object.entries(surfaces).flatMap(([name, surface]): Pair[] => [
      [`focus ring on ${name}`, token("--ring"), surface, INTERFACE_CONTRAST],
      [`teal text on ${name}`, token("--codeitoris-teal-text"), surface, TEXT_CONTRAST],
      [`M marker on ${name}`, token("--codeitoris-change-modified"), surface, TEXT_CONTRAST],
      [`A marker on ${name}`, token("--codeitoris-change-added"), surface, TEXT_CONTRAST],
      [`D marker on ${name}`, token("--codeitoris-change-deleted"), surface, TEXT_CONTRAST],
    ]),
  ];
}

describe("Codeitoris look contrast", () => {
  for (const [mode, tokens] of [
    ["light", light],
    ["dark", dark],
  ] as const) {
    it.each(pairs(tokens, SURFACES[mode]))(`${mode}: %s`, (_what, fg, bg, minimum) => {
      expect(contrastRatio(fg, bg)).toBeGreaterThanOrEqual(minimum);
    });
  }

  it("keeps the brand ring when it already reads on a theme's background", () => {
    const scale = ["#0b4f4a", "#0f766e", "#4fbfb3"];
    expect(firstReadableStep(["#0f766e", ...scale], ["#ffffff"], INTERFACE_CONTRAST)).toBe(
      "#0f766e",
    );
  });

  it("moves to a lighter step on a dark theme background", () => {
    const scale = ["#0b4f4a", "#0f766e", "#4fbfb3"];
    expect(firstReadableStep(["#0f766e", ...scale], ["#2b2b2b"], INTERFACE_CONTRAST)).toBe(
      "#4fbfb3",
    );
  });

  it("finds no step when every one fails, so the caller falls back", () => {
    expect(firstReadableStep(["#0f766e", "#14998e"], ["#11807a"], INTERFACE_CONTRAST)).toBeNull();
  });
});
