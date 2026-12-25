// @effect-diagnostics nodeBuiltinImport:off globalTimers:off -- the launcher is a long-running child process whose stderr lines are read as they come; the bridge runs outside the Effect runtime like the code intelligence pool.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

import { managedLauncherPath } from "./launcherInstall.ts";

/** How to start the `testpilot` command: an executable, and arguments that go before the command's own. */
export interface LauncherCommand {
  readonly file: string;
  readonly prefix: ReadonlyArray<string>;
}

export interface LauncherResult {
  readonly code: number | null;
  /** The run was cut short through its signal. */
  readonly killed: boolean;
  readonly stdout: string;
  /** The last lines the launcher wrote to stderr: progress, and on failure what to do next. */
  readonly stderr: ReadonlyArray<string>;
}

const MAX_STDOUT_BYTES = 256 * 1024;
const KEPT_STDERR_LINES = 20;
const MAX_STDERR_LINE = 2000;

// Every argument the bridge passes is a fixed word, a profile name, an instance id or an address,
// so none needs quoting, including on the cmd.exe line a Windows batch file needs. The launcher has
// no `--` terminator, so only an option name may start with a dash.
const SAFE_ARGUMENT = /^(--[a-z]+|[A-Za-z0-9][A-Za-z0-9_.:-]{0,252})$/;

const isSafeArgument = (value: string) => SAFE_ARGUMENT.test(value);

function isFile(path: string) {
  try {
    return NodeFS.statSync(path).isFile();
  } catch {
    return false;
  }
}

/**
 * The `testpilot` launcher: `TESTPILOT_LAUNCHER` when it names a file, else the first `testpilot`
 * on `PATH`, else the one Codeitoris installed. Null when there is none.
 */
export function locateLauncher(env: NodeJS.ProcessEnv, platform: NodeJS.Platform): string | null {
  const configured = env.TESTPILOT_LAUNCHER?.trim();
  if (configured) return isFile(configured) ? configured : null;
  const path = (platform === "win32" ? (env.Path ?? env.PATH) : env.PATH) ?? "";
  const extensions = platform === "win32" ? [".exe", ".bat", ".cmd"] : [""];
  const delimiter = platform === "win32" ? ";" : ":";
  for (const folder of path.split(delimiter)) {
    if (folder.trim() === "") continue;
    for (const extension of extensions) {
      const candidate = NodePath.join(folder.trim(), `testpilot${extension}`);
      if (isFile(candidate)) return candidate;
    }
  }
  const managed = platform === "win32" ? managedLauncherPath(env) : null;
  return managed !== null && isFile(managed) ? managed : null;
}

function spawnLauncher(
  command: LauncherCommand,
  args: ReadonlyArray<string>,
  env: NodeJS.ProcessEnv,
) {
  const unsafe = args.find((arg) => !isSafeArgument(arg));
  if (unsafe !== undefined)
    throw new Error(`Refused to pass ${JSON.stringify(unsafe)} to the launcher.`);
  const all = [...command.prefix, ...args];
  const options: NodeChildProcess.SpawnOptions = {
    env,
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
  };
  if (/\.(bat|cmd)$/i.test(command.file)) {
    if (/["%^&|<>]/.test(command.file))
      throw new Error("The launcher's path has characters cmd.exe would read.");
    const line = `"${command.file}" ${all.join(" ")}`;
    return NodeChildProcess.spawn(env.ComSpec ?? "cmd.exe", ["/d", "/s", "/c", `"${line}"`], {
      ...options,
      windowsVerbatimArguments: true,
    });
  }
  return NodeChildProcess.spawn(command.file, all, options);
}

// A batch launcher runs java under cmd.exe, and killing cmd.exe alone leaves java running.
function killTree(child: NodeChildProcess.ChildProcess, platform: NodeJS.Platform) {
  if (platform === "win32" && child.pid !== undefined) {
    NodeChildProcess.spawn("taskkill", ["/pid", String(child.pid), "/t", "/f"], {
      windowsHide: true,
      stdio: "ignore",
    }).once("error", () => child.kill());
    return;
  }
  child.kill();
}

/**
 * Runs one launcher command to its end. `onLine` gets each stderr line as it is written. Aborting
 * `signal` kills the launcher, which is how a run past its timeout ends.
 */
export function runLauncher(
  command: LauncherCommand,
  args: ReadonlyArray<string>,
  options: {
    readonly env: NodeJS.ProcessEnv;
    readonly platform: NodeJS.Platform;
    readonly signal?: AbortSignal;
    readonly onLine?: (line: string) => void;
  },
): Promise<LauncherResult> {
  return new Promise((resolve, reject) => {
    let child: NodeChildProcess.ChildProcess;
    try {
      child = spawnLauncher(command, args, options.env);
    } catch (error) {
      reject(error);
      return;
    }
    const stdout: Array<Buffer> = [];
    let stdoutBytes = 0;
    const stderr: Array<string> = [];
    let partial = "";
    const kill = () => killTree(child, options.platform);
    options.signal?.addEventListener("abort", kill, { once: true });
    if (options.signal?.aborted === true) kill();
    const keepLine = (line: string) => {
      const trimmed = line.trimEnd().slice(0, MAX_STDERR_LINE);
      if (trimmed === "") return;
      stderr.push(trimmed);
      if (stderr.length > KEPT_STDERR_LINES) stderr.shift();
      options.onLine?.(trimmed);
    };
    child.stdout?.on("data", (chunk: Buffer) => {
      if (stdoutBytes >= MAX_STDOUT_BYTES) return;
      stdout.push(chunk.subarray(0, MAX_STDOUT_BYTES - stdoutBytes));
      stdoutBytes += chunk.length;
    });
    child.stderr?.setEncoding("utf8");
    child.stderr?.on("data", (chunk: string) => {
      const lines = (partial + chunk).split(/\r?\n|\r/);
      partial = (lines.pop() ?? "").slice(-MAX_STDERR_LINE);
      for (const line of lines) keepLine(line);
    });
    child.once("error", (error) => {
      options.signal?.removeEventListener("abort", kill);
      reject(error);
    });
    child.once("close", (code) => {
      options.signal?.removeEventListener("abort", kill);
      keepLine(partial);
      resolve({
        code,
        killed: options.signal?.aborted ?? false,
        stdout: Buffer.concat(stdout).toString("utf8"),
        stderr,
      });
    });
  });
}

/** The launcher's own words for a failure: its last stderr line, which says what to do next. */
export function launcherFailure(result: LauncherResult, fallback: string): string {
  return result.stderr.at(-1) ?? fallback;
}
