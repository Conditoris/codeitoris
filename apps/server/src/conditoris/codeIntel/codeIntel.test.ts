// @effect-diagnostics nodeBuiltinImport:off -- builds folders with links on disk for plain async code.
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeURL from "node:url";

import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";

import { createCodeIntel, toLocation } from "./codeIntel.ts";

let base: string;
let folder: string;
let outside: string;

const range = { start: { line: 0, character: 6 } };

beforeAll(() => {
  base = NodeFS.realpathSync(
    NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "codeitoris-intel-")),
  );
  folder = NodePath.join(base, "worktree");
  outside = NodePath.join(base, "elsewhere");
  NodeFS.mkdirSync(NodePath.join(folder, "src"), { recursive: true });
  NodeFS.mkdirSync(outside, { recursive: true });
  NodeFS.writeFileSync(NodePath.join(folder, "src", "Bed.kt"), "class Bed\n");
  NodeFS.writeFileSync(NodePath.join(outside, "Secret.kt"), "class Secret\n");
  // A junction needs no extra rights on Windows; elsewhere the type is ignored.
  NodeFS.symlinkSync(outside, NodePath.join(folder, "escape"), "junction");
});

afterAll(() => NodeFS.rmSync(base, { recursive: true, force: true }));

describe("createCodeIntel", () => {
  it("refuses a file whose link leads out of the session's folder", async () => {
    const codeIntel = createCodeIntel({
      stateDir: NodePath.join(base, "state"),
      languageServersHome: NodePath.join(base, "servers"),
      platform: "win32",
      arch: "x64",
      env: {},
    });
    const request = {
      folder,
      position: { path: "escape/Secret.kt", line: 1, column: 7 },
      word: "Secret",
    };
    await expect(codeIntel.definition(request)).resolves.toEqual({
      tier: "approximate",
      locations: [],
      reason: "That file is outside the session's folder.",
      truncated: false,
    });
    await expect(codeIntel.hover(request)).resolves.toMatchObject({ markdown: null });
    await codeIntel.stopAll();
  });
});

describe("toLocation", () => {
  const at = (file: string) => ({ uri: NodeURL.pathToFileURL(file).href, range });

  it("keeps a place inside the folder with its line", async () => {
    await expect(toLocation(folder, at(NodePath.join(folder, "src", "Bed.kt")))).resolves.toEqual({
      path: "src/Bed.kt",
      line: 1,
      column: 7,
      preview: "class Bed",
      outside: null,
      kind: null,
    });
  });

  it("drops a place outside the folder, and one reached through a link out of it", async () => {
    await expect(toLocation(folder, at(NodePath.join(outside, "Secret.kt")))).resolves.toBeNull();
    await expect(
      toLocation(folder, at(NodePath.join(folder, "escape", "Secret.kt"))),
    ).resolves.toBeNull();
  });

  it("names a place inside a library jar without reading anything", async () => {
    await expect(
      toLocation(folder, { uri: "jar:file:///libs/core-sources.jar!/sample/Bed.kt", range }),
    ).resolves.toMatchObject({ path: null, outside: "Bed.kt", preview: "" });
  });
});
