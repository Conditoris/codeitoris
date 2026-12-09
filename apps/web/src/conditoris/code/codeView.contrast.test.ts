// @effect-diagnostics nodeBuiltinImport:off - reads the stylesheet it measures.
import * as NodeFS from "node:fs";

import { describe, expect, it } from "vite-plus/test";

import { contrastRatio, INTERFACE_CONTRAST, TEXT_CONTRAST } from "../look/contrast";

const css = NodeFS.readFileSync(new URL("./codeView.css", import.meta.url), "utf8");

function block(selector: string): Record<string, string> {
  const start = css.indexOf(`${selector} {`);
  if (start === -1) throw new Error(`No ${selector} block`);
  const body = css.slice(start, css.indexOf("}", start));
  return Object.fromEntries(
    [...body.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(([, name, value]) => [name, value!.trim()]),
  );
}

const light = block("[data-code-view]");
const dark = { ...light, ...block(":root.dark [data-code-view]") };

const TEXT_ON_CODE = [
  "--cv-fg",
  "--cv-gutter",
  "--cv-keyword",
  "--cv-string",
  "--cv-comment",
  "--cv-number",
  "--cv-type",
  "--cv-function",
  "--cv-property",
  "--cv-mm-tag",
  "--cv-mm-placeholder",
];

function pairs(tokens: Record<string, string>) {
  const token = (name: string) => {
    const value = tokens[name];
    if (value === undefined) throw new Error(`${name} is not set`);
    return value;
  };
  return [
    ...TEXT_ON_CODE.map((name) => [name, token(name), token("--cv-bg"), TEXT_CONTRAST] as const),
    ...TEXT_ON_CODE.map(
      (name) =>
        [
          `${name} on the active line`,
          token(name),
          token("--cv-active-line"),
          TEXT_CONTRAST,
        ] as const,
    ),
    ["corrected lines", token("--cv-corrected-fg"), token("--cv-corrected-bg"), TEXT_CONTRAST],
    ["correction text", token("--cv-fg"), token("--cv-correction-bg"), TEXT_CONTRAST],
    [
      "correction heading",
      token("--cv-correction-heading"),
      token("--cv-correction-bg"),
      TEXT_CONTRAST,
    ],
    ["correction code", token("--cv-fg"), token("--cv-correction-code-bg"), TEXT_CONTRAST],
    ["moved mark", token("--cv-moved-fg"), token("--cv-moved-bg"), TEXT_CONTRAST],
    ["correction border", token("--cv-correction-border"), token("--cv-bg"), INTERFACE_CONTRAST],
    ["selected text", token("--cv-fg"), token("--cv-selection"), TEXT_CONTRAST],
    ["approximate marker", token("--cv-approx-fg"), token("--cv-approx-bg"), TEXT_CONTRAST],
    ["hover card text", token("--cv-fg"), token("--cv-tooltip-bg"), TEXT_CONTRAST],
    ["hover card border", token("--cv-tooltip-border"), token("--cv-bg"), INTERFACE_CONTRAST],
    ["link to a definition", token("--cv-link"), token("--cv-bg"), TEXT_CONTRAST],
    ...TEXT_ON_CODE.map(
      (name) =>
        [
          `${name} on an added line`,
          token(name),
          token("--cv-inserted-bg"),
          TEXT_CONTRAST,
        ] as const,
    ),
    ["removed lines", token("--cv-deleted-fg"), token("--cv-deleted-bg"), TEXT_CONTRAST],
  ] as const;
}

describe("file viewer contrast", () => {
  for (const [mode, tokens] of [
    ["light", light],
    ["dark", dark],
  ] as const) {
    it.each(pairs(tokens))(`${mode}: %s`, (_what, fg, bg, minimum) => {
      expect(contrastRatio(fg, bg)).toBeGreaterThanOrEqual(minimum);
    });
  }
});
