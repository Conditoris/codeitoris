import { describe, expect, it } from "vite-plus/test";

import {
  contentHashOf,
  fenced,
  linesOf,
  originalAt,
  placeCorrection,
  reviewPrompt,
} from "./corrections.ts";

const FILE = [
  "class Portal {", // 1
  "  fun open() {", // 2
  "    spawn()", // 3
  "  }", // 4
  "", // 5
  "  fun close() {", // 6
  "    despawn()", // 7
  "  }", // 8
  "}", // 9
];

const correction = { startLine: 6, endLine: 8 };
const original = originalAt(FILE, 6, 8);

describe("placeCorrection", () => {
  it("keeps the range when the file is unchanged", () => {
    const placed = placeCorrection({
      lines: FILE,
      contentHash: "same",
      file: { contentHash: "same" },
      correction,
      original: null,
    });
    expect(placed).toEqual({
      status: "placed",
      startLine: 6,
      endLine: 8,
      original: "  fun close() {\n    despawn()\n  }",
    });
  });

  it("follows the original and its context when lines were added above", () => {
    const edited = ["// header", "", ...FILE];
    const placed = placeCorrection({
      lines: edited,
      contentHash: "new",
      file: { contentHash: "old" },
      correction,
      original,
    });
    expect(placed).toMatchObject({ status: "moved", startLine: 8, endLine: 10 });
  });

  it("stays placed when the original and its context are still on the same lines", () => {
    const edited = [...FILE, "// footer"];
    const placed = placeCorrection({
      lines: edited,
      contentHash: "new",
      file: { contentHash: "old" },
      correction,
      original,
    });
    expect(placed).toMatchObject({ status: "placed", startLine: 6, endLine: 8 });
  });

  it("marks the correction moved when only the original itself still matches", () => {
    const edited = [...FILE.slice(0, 4), "  // spacer", ...FILE.slice(5, 9)];
    edited.splice(4, 0, "  val x = 1");
    const placed = placeCorrection({
      lines: edited,
      contentHash: "new",
      file: { contentHash: "old" },
      correction,
      original: { ...original, before: "something else" },
    });
    expect(placed.status).toBe("moved");
    expect(edited.slice(placed.startLine - 1, placed.endLine)).toEqual(FILE.slice(5, 8));
  });

  it("is unplaced when the original alone appears twice", () => {
    const edited = [...FILE.slice(5, 8), "", ...FILE];
    const placed = placeCorrection({
      lines: edited,
      contentHash: "new",
      file: { contentHash: "old" },
      correction,
      original: { code: original.code, before: "", after: "gone" },
    });
    expect(placed.status).toBe("unplaced");
  });

  it("never matches a closing brace or a blank line by itself", () => {
    const placed = placeCorrection({
      lines: ["// moved", ...FILE],
      contentHash: "new",
      file: { contentHash: "old" },
      correction: { startLine: 9, endLine: 9 },
      original: { code: "}", before: "gone", after: "" },
    });
    expect(placed.status).toBe("unplaced");
  });

  it("is unplaced without the original, keeping the old range as a hint", () => {
    const placed = placeCorrection({
      lines: ["", ...FILE],
      contentHash: "new",
      file: { contentHash: "old" },
      correction,
      original: null,
    });
    expect(placed).toEqual({ status: "unplaced", startLine: 6, endLine: 8, original: null });
  });

  it("is unplaced when the agent rewrote the code", () => {
    const placed = placeCorrection({
      lines: FILE.map((line) => line.replace("despawn", "remove")),
      contentHash: "new",
      file: { contentHash: "old" },
      correction,
      original,
    });
    expect(placed.status).toBe("unplaced");
    expect(placed.original).toBe(original.code);
  });
});

describe("originalAt", () => {
  it("takes up to three lines either side, fewer at the file's edges", () => {
    expect(originalAt(FILE, 1, 1)).toEqual({
      code: "class Portal {",
      before: "",
      after: "  fun open() {\n    spawn()\n  }",
    });
  });
});

describe("linesOf", () => {
  it("reads CRLF and LF files alike", () => {
    expect(linesOf("a\r\nb\nc")).toEqual(["a", "b", "c"]);
  });
});

describe("contentHashOf", () => {
  it("is SHA-256 in hex", async () => {
    expect(await contentHashOf("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });
});

describe("reviewPrompt", () => {
  it("lists each correction with its file, lines, original and replacement", () => {
    const prompt = reviewPrompt([
      {
        path: "src/Portal.kt",
        correction: {
          id: "a",
          kind: "replace",
          startLine: 6,
          endLine: 8,
          note: "Close it quietly.",
          mockup: "fun close() = Unit",
        },
        placement: { status: "placed", startLine: 6, endLine: 8, original: original.code },
      },
      {
        path: "config.yml",
        correction: {
          id: "b",
          kind: "delete",
          startLine: 2,
          endLine: 2,
          note: "Not needed.",
          mockup: null,
        },
        placement: { status: "unplaced", startLine: 2, endLine: 2, original: null },
      },
    ]);
    expect(prompt).toContain("left 2 corrections");
    expect(prompt).toContain("### 1. Replace in src/Portal.kt, lines 6 to 8");
    expect(prompt).toContain("```\n  fun close() {\n    despawn()\n  }\n```");
    expect(prompt).toContain("Replace it with code like this:\n\n```\nfun close() = Unit\n```");
    expect(prompt).toContain("Note:\n\n```text\nClose it quietly.\n```");
    expect(prompt).toContain("### 2. Delete in config.yml, line 2");
    expect(prompt).toContain("Not located");
  });
});

describe("fenced", () => {
  it("outgrows backtick runs inside the code", () => {
    expect(fenced("a ``` b")).toBe("````\na ``` b\n````");
  });
});
