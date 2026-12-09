// @effect-diagnostics nodeBuiltinImport:off -- plays a language server process with in-memory streams.
import * as NodeChildProcess from "node:child_process";
import * as NodeCrypto from "node:crypto";
import * as NodeEvents from "node:events";
import * as NodeStream from "node:stream";

import type { CodeIntelSettings } from "@conditoris/client/codeIntel";
import { describe, expect, it } from "vite-plus/test";

import { createFrameReader, frame } from "./jsonRpc.ts";
import { LanguageServerPool, NotReadyError, serverEnv } from "./languageServers.ts";

interface FakeOptions {
  /** What the server says once its import finishes. */
  readonly importStatus?: "SUCCESS" | "FAILED";
}

/** A language server that answers initialize, definition and shutdown, and logs its life. */
function fakeServer(log: string[], name: string, options: FakeOptions = {}) {
  const stdin = new NodeStream.PassThrough();
  const stdout = new NodeStream.PassThrough();
  const child = Object.assign(new NodeEvents.EventEmitter(), {
    stdin,
    stdout,
    stderr: new NodeStream.PassThrough(),
    // No pid, so the pool never signals a real process group on its behalf.
    pid: undefined,
    exitCode: null as number | null,
    signalCode: null,
    kill: () => exit(),
  });
  const send = (message: object) => stdout.write(frame({ jsonrpc: "2.0", ...message }));
  const exit = () => {
    if (child.exitCode !== null) return true;
    child.exitCode = 0;
    log.push(`exit ${name}`);
    setImmediate(() => child.emit("exit", 0));
    return true;
  };
  stdin.on(
    "data",
    createFrameReader((raw) => {
      const message = raw as { id?: number; method: string; params?: unknown };
      if (message.method === "initialize") {
        send({ id: message.id, result: { capabilities: {} } });
      } else if (message.method === "initialized") {
        send({
          method: "intellij/workspaceImportState",
          params: {
            phase: "FINISHED",
            folders: [{ tool: "gradle", status: options.importStatus ?? "SUCCESS" }],
          },
        });
      } else if (message.method === "textDocument/definition") {
        send({
          id: message.id,
          result: [{ uri: "file:///repo/A.kt", range: { start: { line: 2, character: 6 } } }],
        });
      } else if (message.method === "shutdown") {
        send({ id: message.id, result: null });
      } else if (message.method === "exit") {
        exit();
      }
    }),
  );
  log.push(`spawn ${name}`);
  return child as unknown as NodeChildProcess.ChildProcess;
}

function makePool(settings: CodeIntelSettings, options: FakeOptions = {}, minuteMs = 50) {
  const log: string[] = [];
  // The pool names a server's folder by a hash of its repository, which tells the fake its name.
  const roots = new Map(
    ["one", "two", "three"].map((root) => [
      NodeCrypto.createHash("sha256").update(root).digest("hex").slice(0, 16),
      root,
    ]),
  );
  const alive = new Set<string>();
  let peak = 0;
  const pool = new LanguageServerPool({
    executable: () => "intellij-server",
    systemDir: "unused",
    settings: () => settings,
    platform: "linux",
    arch: "x64",
    env: {},
    checkExecutable: async () => null,
    spawnServer: (_executable, args) => {
      const hash = args
        .find((arg) => arg.startsWith("--system-path="))!
        .split(/[\\/]/)
        .at(-1)!;
      const name = roots.get(hash)!;
      const child = fakeServer(log, name, options);
      alive.add(name);
      peak = Math.max(peak, alive.size);
      child.on("exit", () => alive.delete(name));
      expect(args).toContain("--stdio");
      return child;
    },
    measureMemory: async () => 1000,
    timing: { quietReadyMs: 10, minuteMs },
  });
  const ask = (root: string) =>
    pool.definition(root, `/${root}/A.kt`, "class A", { line: 0, character: 6 });
  return { pool, log, alive, ask, peak: () => peak };
}

const until = (check: () => boolean) => expect.poll(check).toBe(true);

describe("LanguageServerPool", () => {
  it("starts a server on the first request and answers once it has loaded the project", async () => {
    const { pool, ask } = makePool({ maxServers: 2, idleMinutes: 10 });
    await expect(ask("one")).rejects.toBeInstanceOf(NotReadyError);
    await until(() => pool.views()[0]?.state === "ready");
    await expect(ask("one")).resolves.toEqual([
      { uri: "file:///repo/A.kt", range: { start: { line: 2, character: 6 } } },
    ]);
    await pool.stopAll();
  });

  it("keeps a full pool's server until it sits unused, then starts the next one", async () => {
    const { pool, log, ask, peak } = makePool({ maxServers: 1, idleMinutes: 1 }, {}, 400);
    await ask("one").catch(() => {});
    await until(() => pool.views()[0]?.state === "ready");
    await expect(ask("two")).rejects.toThrow("Your limit of 1 language server is in use by one.");
    await expect(ask("one")).resolves.toHaveLength(1);
    expect(log).toEqual(["spawn one"]);
    await until(() => log.includes("exit one"));
    await ask("two").catch(() => {});
    await until(() => log.includes("spawn two"));
    expect(log).toEqual(["spawn one", "exit one", "spawn two"]);
    expect(peak()).toBe(1);
    await pool.stopAll();
  });

  it("refuses to run a server that fails its checksum", async () => {
    let spawned = false;
    const refusing = new LanguageServerPool({
      executable: () => "intellij-server",
      systemDir: "unused",
      settings: () => ({ maxServers: 1, idleMinutes: 10 }),
      platform: "linux",
      arch: "x64",
      env: {},
      checkExecutable: async () => "Not the pinned build.",
      spawnServer: () => {
        spawned = true;
        throw new Error("spawned");
      },
    });
    const ask = () => refusing.definition("one", "/one/A.kt", "class A", { line: 0, character: 6 });
    await ask().catch(() => {});
    await until(() => refusing.views()[0]?.state === "failed");
    await expect(ask()).rejects.toThrow("Not the pinned build.");
    expect(spawned).toBe(false);
    await refusing.stopAll();
  });

  it("stops a server that sat unused for the idle time", async () => {
    const { pool, log, ask } = makePool({ maxServers: 2, idleMinutes: 1 });
    await ask("one").catch(() => {});
    await until(() => log.includes("exit one"));
    expect(pool.views()).toEqual([]);
  });

  it("runs none with a limit of zero", async () => {
    const { pool, log, ask } = makePool({ maxServers: 0, idleMinutes: 10 });
    await expect(ask("one")).rejects.toThrow("Your limit allows no language servers.");
    expect(log).toEqual([]);
    await pool.stopAll();
  });

  it("stops a server whose build failed to import, and does not restart it on the next request", async () => {
    const { pool, log, ask } = makePool(
      { maxServers: 2, idleMinutes: 10 },
      { importStatus: "FAILED" },
    );
    await ask("one").catch(() => {});
    await until(() => pool.views()[0]?.state === "failed");
    await expect(ask("one")).rejects.toThrow(/could not import this repository/);
    expect(log).toEqual(["spawn one", "exit one"]);
    expect(pool.views()).toMatchObject([{ root: "one", state: "failed" }]);
    await pool.stop("one");
    await ask("one").catch(() => {});
    await until(() => log.length >= 3);
    expect(log[2]).toBe("spawn one");
    await pool.stopAll();
  });

  it("stops every server at teardown and starts no more", async () => {
    const { pool, alive, ask } = makePool({ maxServers: 2, idleMinutes: 10 });
    await ask("one").catch(() => {});
    await ask("two").catch(() => {});
    await until(() => alive.size === 2);
    await pool.stopAll();
    expect(alive.size).toBe(0);
    await ask("three").catch(() => {});
    await pool.stopAll();
    expect(alive.size).toBe(0);
  });
});

describe("serverEnv", () => {
  const host = {
    Path: "C:/bin",
    JAVA_HOME: "C:/jdk",
    USERPROFILE: "C:/Users/sample",
    GITHUB_TOKEN: "secret",
    CODEITORIS_BACKEND_TOKEN: "secret",
  };

  it("keeps what the server needs and drops tokens", () => {
    expect(serverEnv(host, "win32")).toEqual({
      Path: "C:/bin",
      JAVA_HOME: "C:/jdk",
      USERPROFILE: "C:/Users/sample",
    });
  });

  it("matches names exactly outside Windows", () => {
    expect(serverEnv({ ...host, PATH: "/usr/bin" }, "linux")).toEqual({
      PATH: "/usr/bin",
      JAVA_HOME: "C:/jdk",
      USERPROFILE: "C:/Users/sample",
    });
  });
});
