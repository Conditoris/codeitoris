// @effect-diagnostics nodeBuiltinImport:off -- asks the operating system about child processes the language server pool runs outside the Effect runtime.
import * as NodeChildProcess from "node:child_process";

interface ProcessRow {
  readonly pid: number;
  readonly parent: number;
  readonly bytes: number;
}

const run = (command: string, args: ReadonlyArray<string>) =>
  new Promise<string | null>((resolve) => {
    NodeChildProcess.execFile(
      command,
      [...args],
      { windowsHide: true, timeout: 10_000, maxBuffer: 16 * 1024 * 1024 },
      (error, stdout) => resolve(error === null ? stdout : null),
    );
  });

const powershell = (script: string) =>
  run("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script]);

/** Every process on the machine with its parent and resident memory, or null if the system will not say. */
async function processTable(platform: NodeJS.Platform): Promise<ReadonlyArray<ProcessRow> | null> {
  const output =
    platform === "win32"
      ? await powershell(
          'Get-CimInstance Win32_Process | ForEach-Object { "$($_.ProcessId) $($_.ParentProcessId) $($_.WorkingSetSize)" }',
        )
      : await run("ps", ["-A", "-o", "pid=,ppid=,rss="]);
  if (output === null) return null;
  const toBytes = platform === "win32" ? 1 : 1024;
  return output
    .split("\n")
    .map((line) => line.trim().split(/\s+/).map(Number))
    .filter((parts) => parts.length === 3 && parts.every(Number.isFinite))
    .map(([pid, parent, size]) => ({ pid: pid!, parent: parent!, bytes: size! * toBytes }));
}

/** The process and everything it started, directly or not. */
export function treeOf(rows: ReadonlyArray<ProcessRow>, root: number): ReadonlyArray<ProcessRow> {
  const children = new Map<number, ProcessRow[]>();
  for (const row of rows) {
    if (row.pid === row.parent) continue;
    const siblings = children.get(row.parent) ?? [];
    siblings.push(row);
    children.set(row.parent, siblings);
  }
  const tree = rows.filter((row) => row.pid === root);
  for (let index = 0; index < tree.length; index++) {
    tree.push(...(children.get(tree[index]!.pid) ?? []));
  }
  return tree;
}

/** Resident memory of a process and all its descendants in MiB, or null when unknown. */
export async function treeMemoryMiB(
  pid: number,
  platform: NodeJS.Platform,
): Promise<number | null> {
  const rows = await processTable(platform);
  if (rows === null) return null;
  const tree = treeOf(rows, pid);
  if (tree.length === 0) return null;
  return Math.round(tree.reduce((total, row) => total + row.bytes, 0) / 1024 / 1024);
}

/**
 * Kills a process and everything below it. On POSIX the pool starts each server as the leader of
 * its own process group, so signalling the group reaches every descendant.
 */
export function killTree(pid: number, platform: NodeJS.Platform) {
  if (platform === "win32") {
    void run("taskkill", ["/pid", String(pid), "/T", "/F"]);
    return;
  }
  try {
    process.kill(-pid, "SIGKILL");
  } catch {
    // The group is already gone.
  }
}

/** The command line a process was started with, or null if it is gone. */
export async function commandLineOf(
  pid: number,
  platform: NodeJS.Platform,
): Promise<string | null> {
  const output =
    platform === "win32"
      ? await powershell(`(Get-CimInstance Win32_Process -Filter "ProcessId=${pid}").CommandLine`)
      : await run("ps", ["-o", "args=", "-p", String(pid)]);
  const line = output?.trim() ?? "";
  return line === "" ? null : line;
}

export function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM means it exists but belongs to someone else.
    return (error as { code?: string }).code === "EPERM";
  }
}
