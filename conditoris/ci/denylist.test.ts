import { describe, expect, it } from "vite-plus/test";

import { findInDiff, parseDenylist } from "./denylist.ts";

const terms = parseDenylist("# comment\n\nacme\r\nwidget.internal\n");

describe("parseDenylist", () => {
  it("matches where a word starts, ignoring case", () => {
    expect(terms.map((term) => term.test("AcmeCraft"))).toEqual([true, false]);
    expect(terms.some((term) => term.test("Placme"))).toBe(false);
    expect(terms.some((term) => term.test("api.widget.internal"))).toBe(true);
    expect(terms.some((term) => term.test("widgetXinternal"))).toBe(false);
  });
});

describe("findInDiff", () => {
  const diff = [
    "diff --git a/src/a.ts b/src/a.ts",
    "--- a/src/a.ts",
    "+++ b/src/a.ts",
    "@@ -3,0 +4,2 @@",
    "+const host = 'ok';",
    "+const other = 'ACME';",
    "@@ -10 +12 @@",
    "-const acme = 1;",
    "+const removedTermIsFine = 1;",
    "+++ acme looks like a header but is content",
    "diff --git a/acme/notes.md b/acme/notes.md",
    "--- /dev/null",
    "+++ b/acme/notes.md",
    "@@ -0,0 +1 @@",
    "+hello",
    "diff --git a/gone.ts b/gone.ts",
    "--- a/gone.ts",
    "+++ /dev/null",
    "@@ -1 +0,0 @@",
    "-acme",
  ].join("\n");

  it("reports added lines and paths by location only", () => {
    expect(findInDiff(diff, terms)).toEqual([
      { location: "src/a.ts:5" },
      { location: "src/a.ts:13" },
      { location: "acme/notes.md" },
    ]);
  });
});
