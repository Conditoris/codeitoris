// @effect-diagnostics nodeBuiltinImport:off globalTimers:off globalDate:off extendsNativeError:off -- a language server is a long-lived child process on its own stdio, which Effect's runner does not keep open; the pool runs outside the Effect runtime and the server layer's finalizer stops it.
import * as NodeChildProcess from "node:child_process";
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeURL from "node:url";

import type {
  CodeIntelSettings,
  LanguageServerState,
  LanguageServerView,
} from "@conditoris/client/codeIntel";

import { createRpcConnection, type RpcConnection } from "./jsonRpc.ts";

/**
 * JetBrains' Kotlin language server, pinned. It also answers for Java. Install steps and the
 * checksum are in `conditoris/notes/code-intelligence.md`; Codeitoris does not download it.
 */
export const KOTLIN_LSP_VERSION = "271.3588.0";

const REQUEST_TIMEOUT_MS = 15_000;
const INITIALIZE_TIMEOUT_MS = 120_000;
const SHUTDOWN_GRACE_MS = 5_000;
const MEMORY_STALE_MS = 30_000;
const RETRY_FAILED_MS = 10 * 60_000;
// Without kotlin-lsp's own import notice, a server counts as ready once its progress has been
// quiet this long.
const QUIET_READY_MS = 5_000;

/** Where a person installs language servers, shared by every Codeitoris server on the machine. */
export const languageServersHome = () =>
  NodePath.join(NodeOS.homedir(), ".codeitoris", "language-servers");

export function kotlinServerExecutable(
  platform: NodeJS.Platform,
  home = languageServersHome(),
): string | null {
  const name = platform === "win32" ? "intellij-server.exe" : "intellij-server";
  const executable = NodePath.join(home, "kotlin-lsp", KOTLIN_LSP_VERSION, "bin", name);
  return NodeFS.existsSync(executable) ? executable : null;
}

export const missingServerMessage = (home = languageServersHome()) =>
  `The Kotlin language server ${KOTLIN_LSP_VERSION} is not installed in ${NodePath.join(home, "kotlin-lsp")}, so answers are found by name only. The Codeitoris notes on code intelligence say how to install it.`;

export class NotReadyError extends Error {}

type Position = { readonly line: number; readonly character: number };

interface OpenDocument {
  readonly version: number;
  readonly text: string;
}

interface Server {
  readonly root: string;
  readonly child: NodeChildProcess.ChildProcess;
  readonly rpc: RpcConnection;
  state: LanguageServerState;
  detail: string | null;
  readonly startedAt: number;
  lastUsedAt: number;
  idleTimer: NodeJS.Timeout | null;
  quietTimer: NodeJS.Timeout | null;
  readonly progress: Map<string | number, { readonly title: string; readonly message: string }>;
  readonly documents: Map<string, OpenDocument>;
  memoryMiB: number | null;
  memoryAt: number;
  stopping: Promise<void> | null;
}

export interface LanguageServerPoolOptions {
  readonly executable: () => string | null;
  /** Each repository gets a folder of its own below this, for the server's config and caches. */
  readonly systemDir: string;
  readonly settings: () => CodeIntelSettings;
  readonly platform: NodeJS.Platform;
  readonly spawnServer?: (
    executable: string,
    args: ReadonlyArray<string>,
  ) => NodeChildProcess.ChildProcess;
  readonly measureMemory?: (pid: number) => Promise<number | null>;
  readonly now?: () => number;
  /** Tests shorten the waits; each defaults to the constant of the same name. */
  readonly timing?: { readonly quietReadyMs?: number; readonly minuteMs?: number };
}

/**
 * The language servers alive on this machine, one per repository, started on first use. At
 * most `settings().maxServers` run at once: starting one more stops the one used longest ago.
 * Each stops after `settings().idleMinutes` without a request.
 */
export class LanguageServerPool {
  private readonly servers = new Map<string, Server>();
  private shuttingDown = false;
  private readonly queued = new Set<string>();
  // Why each repository's last server failed, so a broken build is not restarted on every request.
  private readonly failures = new Map<string, { readonly detail: string; readonly at: number }>();
  private startChain: Promise<void> = Promise.resolve();
  private readonly now: () => number;
  private readonly options: LanguageServerPoolOptions;

  constructor(options: LanguageServerPoolOptions) {
    this.options = options;
    this.now = options.now ?? Date.now;
  }

  /**
   * Starts a server for the repository unless one runs or is queued. Starts go one at a time, and
   * each waits for the servers it evicts to exit, so the limit holds for memory too.
   */
  private queueStart(root: string) {
    if (this.queued.has(root)) return;
    this.queued.add(root);
    this.startChain = this.startChain.then(async () => {
      try {
        const executable = this.options.executable();
        const limit = this.options.settings().maxServers;
        if (this.shuttingDown || this.servers.has(root) || executable === null || limit === 0) {
          return;
        }
        await Promise.all(this.evictDownTo(limit - 1));
        if (!this.shuttingDown) this.start(root, executable);
      } finally {
        this.queued.delete(root);
      }
    });
  }

  async definition(root: string, file: string, text: string, at: Position) {
    return this.ask(root, file, text, "textDocument/definition", { position: at });
  }

  async hover(root: string, file: string, text: string, at: Position) {
    return this.ask(root, file, text, "textDocument/hover", { position: at });
  }

  async references(root: string, file: string, text: string, at: Position) {
    return this.ask(root, file, text, "textDocument/references", {
      position: at,
      context: { includeDeclaration: false },
    });
  }

  /** Applies a lowered limit at once; the idle time applies from each server's next request. */
  enforceLimit() {
    void Promise.all(this.evictDownTo(this.options.settings().maxServers));
  }

  views(): ReadonlyArray<LanguageServerView> {
    const failed = [...this.failures]
      .filter(([root]) => !this.servers.has(root))
      .map(([root, failure]): LanguageServerView => {
        const at = new Date(failure.at).toISOString();
        return {
          root,
          state: "failed",
          detail: failure.detail,
          memoryMiB: null,
          startedAt: at,
          lastUsedAt: at,
        };
      });
    const alive = [...this.servers.values()]
      .filter((server) => server.stopping === null)
      .map((server) => {
        if (this.now() - server.memoryAt > MEMORY_STALE_MS) this.refreshMemory(server);
        return {
          root: server.root,
          state: server.state,
          detail: server.detail,
          memoryMiB: server.memoryMiB,
          startedAt: new Date(server.startedAt).toISOString(),
          lastUsedAt: new Date(server.lastUsedAt).toISOString(),
        };
      });
    return [...alive, ...failed];
  }

  /** Stops a repository's server, and forgets a failure so the next request tries again. */
  stop(root: string): Promise<void> {
    this.failures.delete(root);
    const server = this.servers.get(root);
    return server === undefined ? Promise.resolve() : this.stopServer(server);
  }

  /** Teardown: no new servers, then every running one stopped. */
  async stopAll() {
    this.shuttingDown = true;
    await this.startChain;
    await Promise.all([...this.servers.values()].map((server) => this.stopServer(server)));
  }

  private async ask(root: string, file: string, text: string, method: string, params: object) {
    const server = this.servers.get(root);
    if (server === undefined || server.stopping !== null) {
      const failure = this.failures.get(root);
      if (failure !== undefined && this.now() - failure.at < RETRY_FAILED_MS) {
        throw new NotReadyError(failure.detail);
      }
      if (this.options.settings().maxServers === 0) {
        throw new NotReadyError("Your limit allows no language servers.");
      }
      this.queueStart(root);
      throw new NotReadyError(
        "The language server is starting. It loads the project before it answers.",
      );
    }
    this.touch(server);
    if (server.state !== "ready") {
      throw new NotReadyError(server.detail ?? "The language server is starting.");
    }
    const uri = NodeURL.pathToFileURL(file).href;
    this.sync(server, uri, file, text);
    return server.rpc.request(method, { textDocument: { uri }, ...params }, REQUEST_TIMEOUT_MS);
  }

  /** Opens the file in the server, or sends its new text when it changed on disk since. */
  private sync(server: Server, uri: string, file: string, text: string) {
    const open = server.documents.get(uri);
    if (open?.text === text) return;
    if (open === undefined) {
      server.rpc.notify("textDocument/didOpen", {
        textDocument: { uri, languageId: languageIdOf(file), version: 1, text },
      });
      server.documents.set(uri, { version: 1, text });
      return;
    }
    const version = open.version + 1;
    server.rpc.notify("textDocument/didChange", {
      textDocument: { uri, version },
      contentChanges: [{ text }],
    });
    server.documents.set(uri, { version, text });
  }

  private start(root: string, executable: string): Server {
    const systemPath = NodePath.join(
      this.options.systemDir,
      NodeCrypto.createHash("sha256").update(root).digest("hex").slice(0, 16),
    );
    const args = ["--stdio", `--system-path=${systemPath}`, "--data-sharing=none"];
    const child = (this.options.spawnServer ?? defaultSpawn)(executable, args);
    const rpc = createRpcConnection(
      {
        write: (bytes) => {
          if (child.stdin?.writable) child.stdin.write(bytes);
        },
        onData: (listener) => child.stdout?.on("data", listener),
      },
      (method, params) => this.onNotification(server, method, params),
    );
    const at = this.now();
    const server: Server = {
      root,
      child,
      rpc,
      state: "starting",
      detail: "The language server is starting.",
      startedAt: at,
      lastUsedAt: at,
      idleTimer: null,
      quietTimer: null,
      progress: new Map(),
      documents: new Map(),
      memoryMiB: null,
      memoryAt: 0,
      stopping: null,
    };
    this.servers.set(root, server);
    // Its log goes to its own file; an unread stderr pipe would fill and stall it.
    child.stderr?.resume();
    child.on("error", (error) => {
      this.fail(server, `The language server failed to start: ${error.message}`);
      rpc.close("The language server failed to start.");
      this.clearTimers(server);
      if (this.servers.get(root) === server) this.servers.delete(root);
    });
    child.on("exit", (code) => {
      rpc.close("The language server stopped.");
      this.clearTimers(server);
      if (this.servers.get(root) === server) this.servers.delete(root);
      if (server.stopping === null && server.state !== "failed") {
        this.fail(server, `The language server stopped with exit code ${code ?? "unknown"}.`);
      }
    });
    this.touch(server);
    const rootUri = NodeURL.pathToFileURL(root).href;
    rpc
      .request(
        "initialize",
        {
          processId: process.pid,
          rootUri,
          workspaceFolders: [{ uri: rootUri, name: root }],
          capabilities: {
            window: { workDoneProgress: true },
            textDocument: {
              hover: { contentFormat: ["markdown", "plaintext"] },
              definition: { linkSupport: true },
              synchronization: { didSave: false },
            },
          },
        },
        INITIALIZE_TIMEOUT_MS,
      )
      .then(() => {
        rpc.notify("initialized", {});
        if (server.state === "starting") {
          server.state = "importing";
          server.detail = "The language server is loading the project.";
          this.scheduleQuietReady(server);
        }
      })
      .catch((error: unknown) =>
        this.fail(server, `The language server did not start: ${messageOf(error)}`),
      );
    return server;
  }

  private onNotification(server: Server, method: string, params: unknown) {
    if (method === "$/progress") {
      const { token, value } = params as {
        token: string | number;
        value: { kind: string; title?: string; message?: string };
      };
      if (value.kind === "end") server.progress.delete(token);
      else {
        server.progress.set(token, {
          title: value.title ?? server.progress.get(token)?.title ?? "",
          message: value.message ?? "",
        });
      }
      if (server.state === "importing") {
        server.detail = progressDetail(server.progress);
        this.scheduleQuietReady(server);
      }
      return;
    }
    if (method === "intellij/workspaceImportState") {
      const { phase, folders } = params as {
        phase: string;
        folders?: ReadonlyArray<{ status?: string; tool?: string }>;
      };
      if (phase !== "FINISHED") return;
      const failed = (folders ?? []).find((folder) => folder.status !== "SUCCESS");
      if (failed !== undefined) {
        this.fail(
          server,
          `${failed.tool === "gradle" ? "Gradle" : "The build tool"} could not import this repository, so the language server cannot resolve it. Check that the project builds, with its Maven credentials and JDK in place.`,
        );
        void this.stopServer(server);
      }
    }
  }

  private scheduleQuietReady(server: Server) {
    if (server.quietTimer !== null) clearTimeout(server.quietTimer);
    server.quietTimer = setTimeout(() => {
      server.quietTimer = null;
      if (server.state === "importing" && server.progress.size === 0) {
        server.state = "ready";
        server.detail = null;
        this.failures.delete(server.root);
      }
    }, this.options.timing?.quietReadyMs ?? QUIET_READY_MS);
  }

  private touch(server: Server) {
    server.lastUsedAt = this.now();
    if (server.idleTimer !== null) clearTimeout(server.idleTimer);
    server.idleTimer = setTimeout(
      () => void this.stopServer(server),
      this.options.settings().idleMinutes * (this.options.timing?.minuteMs ?? 60_000),
    );
  }

  /** Stops the servers used longest ago until `count` are left; resolves as each exits. */
  private evictDownTo(count: number): ReadonlyArray<Promise<void>> {
    const alive = [...this.servers.values()].toSorted((a, b) => a.lastUsedAt - b.lastUsedAt);
    return alive
      .slice(0, Math.max(0, alive.length - count))
      .map((server) => this.stopServer(server));
  }

  private fail(server: Server, detail: string) {
    server.state = "failed";
    server.detail = detail;
    this.failures.set(server.root, { detail, at: this.now() });
  }

  private clearTimers(server: Server) {
    if (server.idleTimer !== null) clearTimeout(server.idleTimer);
    if (server.quietTimer !== null) clearTimeout(server.quietTimer);
    server.idleTimer = null;
    server.quietTimer = null;
  }

  private stopServer(server: Server): Promise<void> {
    if (server.stopping !== null) return server.stopping;
    this.clearTimers(server);
    server.stopping = (async () => {
      if (server.child.exitCode === null && server.child.signalCode === null) {
        const exited = new Promise<void>((resolve) => server.child.once("exit", () => resolve()));
        try {
          await server.rpc.request("shutdown", null, SHUTDOWN_GRACE_MS);
          server.rpc.notify("exit", null);
        } catch {
          // A server that will not shut down is killed below.
        }
        const timer = setTimeout(
          () => killTree(server.child, this.options.platform),
          SHUTDOWN_GRACE_MS,
        );
        await exited;
        clearTimeout(timer);
      }
      server.rpc.close("The language server stopped.");
      if (this.servers.get(server.root) === server) this.servers.delete(server.root);
    })();
    return server.stopping;
  }

  private refreshMemory(server: Server) {
    const pid = server.child.pid;
    if (pid === undefined) return;
    server.memoryAt = this.now();
    void (this.options.measureMemory ?? ((id) => residentMemoryMiB(id, this.options.platform)))(
      pid,
    ).then((value) => {
      server.memoryMiB = value;
    });
  }
}

function defaultSpawn(executable: string, args: ReadonlyArray<string>) {
  return NodeChildProcess.spawn(executable, [...args], {
    stdio: ["pipe", "pipe", "pipe"],
    windowsHide: true,
  });
}

function killTree(child: NodeChildProcess.ChildProcess, platform: NodeJS.Platform) {
  if (child.pid === undefined) return;
  if (platform === "win32") {
    NodeChildProcess.execFile(
      "taskkill",
      ["/pid", String(child.pid), "/T", "/F"],
      { windowsHide: true },
      () => {},
    );
  } else {
    child.kill("SIGKILL");
  }
}

/** Resident memory of one process in MiB, or null when the system will not say. */
export function residentMemoryMiB(pid: number, platform: NodeJS.Platform): Promise<number | null> {
  return new Promise((resolve) => {
    const done = (error: Error | null, stdout: string, toMiB: (value: number) => number) => {
      const value = Number(stdout.trim());
      resolve(
        error !== null || !Number.isFinite(value) || value <= 0 ? null : Math.round(toMiB(value)),
      );
    };
    if (platform === "win32") {
      NodeChildProcess.execFile(
        "powershell.exe",
        ["-NoProfile", "-NonInteractive", "-Command", `(Get-Process -Id ${pid}).WorkingSet64`],
        { windowsHide: true, timeout: 10_000 },
        (error, stdout) => done(error, stdout, (bytes) => bytes / 1024 / 1024),
      );
    } else {
      NodeChildProcess.execFile(
        "ps",
        ["-o", "rss=", "-p", String(pid)],
        { timeout: 10_000 },
        (error, stdout) => done(error, stdout, (kib) => kib / 1024),
      );
    }
  });
}

function languageIdOf(file: string) {
  if (file.endsWith(".java")) return "java";
  return "kotlin";
}

function progressDetail(
  progress: ReadonlyMap<string | number, { readonly title: string; readonly message: string }>,
) {
  const labels = [...progress.values()]
    .map(({ title, message }) => [title, message].filter((part) => part !== "").join(" "))
    .filter((label) => label !== "");
  return labels.length === 0
    ? "The language server is loading the project."
    : `The language server is loading the project: ${labels.join(", ")}.`;
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));
