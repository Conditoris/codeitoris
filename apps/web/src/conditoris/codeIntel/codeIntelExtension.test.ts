import { EditorState } from "@codemirror/state";
import { describe, expect, it } from "vite-plus/test";

import { plainText, spotAt } from "./codeIntelExtension";

describe("spotAt", () => {
  const state = EditorState.create({ doc: "package sample\n\nval bed = FlowerBed(2, 3) + 1\n" });

  it("reads the identifier under a position with its 1-based line and column", () => {
    const pos = state.doc.toString().indexOf("FlowerBed") + 3;
    expect(spotAt(state, pos)).toEqual({ line: 3, column: 11, word: "FlowerBed" });
  });

  it("has nothing on punctuation or a number", () => {
    const text = state.doc.toString();
    expect(spotAt(state, text.indexOf("(2") + 1)).toBeNull();
    expect(spotAt(state, text.indexOf("+") + 1)).toBeNull();
  });
});

describe("plainText", () => {
  it("keeps a link's text and drops its target", () => {
    expect(
      plainText("See [`id`](file:///d%3A/repo/Registry.kt#L3) and [set](command:jetbrains.go)."),
    ).toBe("See id and set.");
  });

  it("drops emphasis marks", () => {
    expect(plainText("A **bold** and __strong__ word")).toBe("A bold and strong word");
  });
});
