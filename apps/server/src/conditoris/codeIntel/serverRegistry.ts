// @effect-diagnostics nodeBuiltinImport:off -- the pool it serves runs outside the Effect runtime; see languageServers.ts.
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";

import { commandLineOf, isAlive, killTree } from "./processTree.ts";

interface Entry {
  readonly pid: number;
  /** The Codeitoris server process that started it. */
  readonly owner: number;
  readonly systemPath: string;
}

const isEntry = (value: unknown): value is Entry => {
  const entry = value as Partial<Entry> | null;
  return (
    Number.isInteger(entry?.pid) &&
    Number.isInteger(entry?.owner) &&
    typeof entry?.systemPath === "string"
  );
};

/**
 * A file per running language server, so one left behind when Codeitoris crashed is found and
 * stopped at the next start. A server is only killed when the Codeitoris that started it is gone
 * and its command line still names the folder it was given, so a reused pid is left alone.
 */
export function createServerRegistry(dir: string, platform: NodeJS.Platform) {
  const fileOf = (pid: number) => NodePath.join(dir, `${pid}.json`);

  const record = async (pid: number, systemPath: string) => {
    await NodeFSP.mkdir(dir, { recursive: true });
    const entry: Entry = { pid, owner: process.pid, systemPath };
    await NodeFSP.writeFile(fileOf(pid), JSON.stringify(entry));
  };

  const forget = (pid: number) => NodeFSP.rm(fileOf(pid), { force: true });

  /** Stops servers whose Codeitoris is gone. Resolves with how many it stopped. */
  const reapOrphans = async () => {
    const names = await NodeFSP.readdir(dir).catch(() => [] as string[]);
    let stopped = 0;
    for (const name of names.filter((file) => file.endsWith(".json"))) {
      const file = NodePath.join(dir, name);
      const entry: unknown = await NodeFSP.readFile(file, "utf8")
        .then((text) => JSON.parse(text) as unknown)
        .catch(() => null);
      if (isEntry(entry) && entry.owner !== process.pid && isAlive(entry.owner)) continue;
      if (isEntry(entry)) {
        const commandLine = await commandLineOf(entry.pid, platform);
        if (commandLine?.includes(entry.systemPath) === true) {
          killTree(entry.pid, platform);
          stopped++;
        }
      }
      await NodeFSP.rm(file, { force: true });
    }
    return stopped;
  };

  return { record, forget, reapOrphans };
}

export type ServerRegistry = ReturnType<typeof createServerRegistry>;
