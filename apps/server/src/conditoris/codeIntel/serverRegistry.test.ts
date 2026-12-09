// @effect-diagnostics nodeBuiltinImport:off -- writes registry files on disk for plain async code.
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";

import { treeOf } from "./processTree.ts";
import { createServerRegistry } from "./serverRegistry.ts";

// The reaper asks the real system about a real process, so it needs the platform it runs on.
const platform: NodeJS.Platform = NodePath.sep === "\\" ? "win32" : "linux";

let dir: string;

beforeAll(() => {
  dir = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "codeitoris-registry-"));
});

afterAll(() => NodeFS.rmSync(dir, { recursive: true, force: true }));

describe("createServerRegistry", () => {
  it("keeps a live Codeitoris's servers and clears entries whose server is gone", async () => {
    const registry = createServerRegistry(dir, platform);
    const write = (name: string, entry: unknown) =>
      NodeFS.writeFileSync(NodePath.join(dir, name), JSON.stringify(entry));
    // The test runner's parent is alive, so its entry stays.
    write("1.json", { pid: 1, owner: process.ppid, systemPath: "/elsewhere" });
    // The owner is this process, which never ran a server with this folder; nothing is killed.
    write("2.json", { pid: process.pid, owner: process.pid, systemPath: "/no/such/system/path" });
    write("3.json", "not an entry");

    await expect(registry.reapOrphans()).resolves.toBe(0);
    expect(NodeFS.readdirSync(dir).toSorted()).toEqual(["1.json"]);
  });

  it("records and forgets a server", async () => {
    const registry = createServerRegistry(dir, platform);
    await registry.record(4242, "/system");
    expect(NodeFS.existsSync(NodePath.join(dir, "4242.json"))).toBe(true);
    await registry.forget(4242);
    expect(NodeFS.existsSync(NodePath.join(dir, "4242.json"))).toBe(false);
  });
});

describe("treeOf", () => {
  it("finds every descendant of a process and nothing else", () => {
    const rows = [
      { pid: 1, parent: 0, bytes: 1 },
      { pid: 10, parent: 1, bytes: 2 },
      { pid: 11, parent: 10, bytes: 4 },
      { pid: 12, parent: 10, bytes: 8 },
      { pid: 20, parent: 1, bytes: 16 },
    ];
    expect(treeOf(rows, 10).map((row) => row.pid)).toEqual([10, 11, 12]);
  });
});
