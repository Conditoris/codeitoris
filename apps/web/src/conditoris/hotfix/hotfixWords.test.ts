import {
  formatComposerContextReference,
  toComposerContextId,
} from "@t3tools/shared/composerContextReferences";
import { describe, expect, it } from "vite-plus/test";

import { asksForHotfix, pastedHotfixLines } from "./hotfixWords";

describe("asksForHotfix", () => {
  it.each([
    "hotfix claims working during events",
    "Please HOTFIX this.",
    "we need a hot-fix, now",
    "Quick fix: the shop eats items",
    "quickly fix claims",
    "quickly  fix claims",
    "(hotfix)",
    "**hotfix** the shop",
    "`ClaimListener` is wrong, hotfix it",
  ])("counts %j", (prompt) => {
    expect(asksForHotfix(prompt)).toBe(true);
  });

  it.each([
    "fix claims working during events",
    "hotfixes and hotfixed are other words",
    "prehotfix",
    "quick fixes",
    "that was quick\nfix claims",
    "quick-fix",
    "fix it quickly",
    "look at docs/hotfix.md",
    "check out hotfix/alpha-2026.12.09-1-1",
    "merge hotfix-claims",
    "read hotfix.md",
    "@hotfix",
    "/hotfix",
    "/side quickly fix claims",
    "why does `hotfix` show up here?",
    "what is this?\n```\nhotfix claims\n```",
    "what is this?\n```kt\nhotfix claims",
    "~~~\nquick fix\n~~~",
  ])("does not count %j", (prompt) => {
    expect(asksForHotfix(prompt)).toBe(false);
  });

  it("does not count an attachment chip's label", () => {
    const chip = formatComposerContextReference({
      kind: "file",
      contextId: toComposerContextId("file-1"),
      label: "hotfix notes",
    });
    expect(asksForHotfix(`see ${chip} please`)).toBe(false);
  });

  it("does not count pasted lines, but counts the same words typed beside them", () => {
    const pasted = pastedHotfixLines("12:01 shop loaded\r\n12:02 hotfix applied\r\n");
    expect(pasted).toEqual(["12:02 hotfix applied"]);
    expect(asksForHotfix("what is this?\n12:02 hotfix applied", pasted)).toBe(false);
    expect(asksForHotfix("hotfix this\n12:02 hotfix applied", pasted)).toBe(true);
    expect(asksForHotfix("hotfix it: hotfix", ["hotfix"])).toBe(true);
  });

  it("records nothing for a paste without the words", () => {
    expect(pastedHotfixLines("a long log\nwithout them")).toEqual([]);
  });
});
