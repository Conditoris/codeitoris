// @effect-diagnostics nodeBuiltinImport:off -- builds a throwaway Git repository on disk for the index to search.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";

import { createParsers } from "./grammars.ts";
import { columnOfWord, createSymbolIndex, parseGrep } from "./symbolIndex.ts";

const KOTLIN = `package sample.garden

/** A bed of flowers. */
class FlowerBed(val rows: Int, size: Int) : Plot() {
    companion object {
        const val MAX_ROWS = 12
    }

    fun plant(seed: Seed): Boolean = rows < MAX_ROWS

    inner class Row
}

interface Plot

enum class Season { SPRING, AUTUMN }

object Shed

typealias Beds = List<FlowerBed>

fun String.watered() = "$this, watered"
`;

const JAVA = `package sample.garden;

public class Seed {
    private final String kind, colour;

    public Seed(String kind) { this.kind = kind; this.colour = "green"; }

    public String kind() { return kind; }

    enum Size { SMALL, LARGE }
}
`;

const USES = `package sample.garden

fun layout(): FlowerBed = FlowerBed(2, 3)
`;

// Grammars download once per machine; the test keeps them beside its own temp files.
const grammarCache = NodePath.join(NodeOS.tmpdir(), "codeitoris-test-grammars");
let folder = "";

beforeAll(() => {
  folder = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "codeitoris-index-"));
  NodeFS.mkdirSync(NodePath.join(folder, "src"), { recursive: true });
  NodeFS.writeFileSync(NodePath.join(folder, "src", "FlowerBed.kt"), KOTLIN);
  NodeFS.writeFileSync(NodePath.join(folder, "src", "Seed.java"), JAVA);
  NodeFS.writeFileSync(NodePath.join(folder, "src", "Layout.kt"), USES);
  NodeChildProcess.execFileSync("git", ["init", "-q"], { cwd: folder });
});

afterAll(() => NodeFS.rmSync(folder, { recursive: true, force: true }));

// Clearing repository variables case-insensitively also covers the case-sensitive platforms.
describe("createSymbolIndex", () => {
  const index = createSymbolIndex(createParsers(grammarCache), "win32");

  it("finds a Kotlin class by name in an untracked, unbuilt folder", async () => {
    const { found } = await index.definitions(folder, "FlowerBed", "src/Layout.kt");
    expect(found.map(({ path, line, column, kind }) => ({ path, line, column, kind }))).toEqual([
      { path: "src/FlowerBed.kt", line: 4, column: 7, kind: "class" },
    ]);
    expect(found[0]?.signature).toBe("class FlowerBed(val rows: Int, size: Int) : Plot()");
  });

  it("names the kind and the enclosing declaration", async () => {
    const lookup = async (word: string) =>
      (await index.definitions(folder, word, null)).found.map(({ kind, container, line }) => ({
        kind,
        container,
        line,
      }));
    expect(await lookup("MAX_ROWS")).toEqual([
      { kind: "property", container: "FlowerBed", line: 6 },
    ]);
    expect(await lookup("plant")).toEqual([{ kind: "function", container: "FlowerBed", line: 9 }]);
    expect(await lookup("Row")).toEqual([{ kind: "class", container: "FlowerBed", line: 11 }]);
    expect(await lookup("rows")).toEqual([{ kind: "property", container: "FlowerBed", line: 4 }]);
    expect(await lookup("Plot")).toEqual([{ kind: "interface", container: null, line: 14 }]);
    expect(await lookup("Season")).toEqual([{ kind: "enum class", container: null, line: 16 }]);
    expect(await lookup("AUTUMN")).toEqual([{ kind: "enum entry", container: "Season", line: 16 }]);
    expect(await lookup("Shed")).toEqual([{ kind: "object", container: null, line: 18 }]);
    expect(await lookup("Beds")).toEqual([{ kind: "typealias", container: null, line: 20 }]);
    expect(await lookup("watered")).toEqual([{ kind: "function", container: null, line: 22 }]);
  });

  it("leaves out a constructor parameter that is not a property", async () => {
    expect((await index.definitions(folder, "size", null)).found).toEqual([]);
  });

  it("reads Java declarations", async () => {
    const lookup = async (word: string) =>
      (await index.definitions(folder, word, null)).found.map(({ kind, line }) => ({ kind, line }));
    expect(await lookup("Seed")).toEqual([
      { kind: "class", line: 3 },
      { kind: "constructor", line: 6 },
    ]);
    expect(await lookup("colour")).toEqual([{ kind: "field", line: 4 }]);
    expect(await lookup("kind")).toEqual([
      { kind: "field", line: 4 },
      { kind: "method", line: 8 },
    ]);
    expect(await lookup("LARGE")).toEqual([{ kind: "enum entry", line: 10 }]);
  });

  it("finds every use of a word as approximate references", async () => {
    const { found } = await index.references(folder, "FlowerBed");
    expect(found.map(({ path, line, column }) => `${path}:${line}:${column}`).toSorted()).toEqual([
      "src/FlowerBed.kt:20:23",
      "src/FlowerBed.kt:4:7",
      "src/Layout.kt:3:15",
    ]);
  });

  it("answers nothing for a word that is not an identifier", async () => {
    expect((await index.definitions(folder, "-e", null)).found).toEqual([]);
    expect((await index.references(folder, "a b")).found).toEqual([]);
  });
});

describe("parseGrep", () => {
  it("reads path, line and text from NUL-separated records", () => {
    expect(parseGrep("src/A.kt\u000012\u0000class A {\r\nsrc\\B.kt\u00003\u0000val b\n")).toEqual([
      { path: "src/A.kt", line: 12, text: "class A {" },
      { path: "src/B.kt", line: 3, text: "val b" },
    ]);
  });
});

describe("columnOfWord", () => {
  it("skips the word inside a longer identifier", () => {
    expect(columnOfWord("val FlowerBeds = FlowerBed()", "FlowerBed")).toBe(18);
    expect(columnOfWord("nothing here", "FlowerBed")).toBe(1);
  });
});
