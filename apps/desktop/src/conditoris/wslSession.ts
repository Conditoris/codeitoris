import { WSL_SESSION_POINTER_PATH } from "@t3tools/shared/conditoris/wslSession";
import * as Effect from "effect/Effect";

import { runWslCommand } from "./wslCommand.ts";

// Without drive mounts wslpath fails, and the pointer goes away so the WSL server keeps a session
// of its own instead of reading a stale folder.
const POINTER_SCRIPT = [
  "set -e",
  'dir=$(wslpath -u "$2" 2>/dev/null) || dir=""',
  'if [ -z "$dir" ] || [ ! -d "$dir" ]; then rm -f "$1"; exit 0; fi',
  'mkdir -p "$(dirname "$1")"',
  'tmp=$(mktemp "$1.XXXXXX")',
  "trap 'rm -f \"$tmp\"' EXIT",
  'printf \'%s\n\' "$dir" > "$tmp"',
  'chmod 644 "$tmp"',
  'mv -f "$tmp" "$1"',
].join("\n");

export const buildWslSessionPointerArgs = (
  distro: string | null,
  windowsStateDir: string,
): ReadonlyArray<string> => [
  ...(distro ? ["-d", distro] : []),
  "-u",
  "root",
  "--exec",
  "sh",
  "-c",
  POINTER_SCRIPT,
  "sh",
  WSL_SESSION_POINTER_PATH,
  windowsStateDir,
];

/**
 * Point the WSL server at the Windows server's state folder before each WSL launch, so both keep
 * one Codeitoris session and a sign-in or sign-out on either side applies to both.
 */
export const writeWslSessionPointer = Effect.fn("codeitoris.wsl.writeSessionPointer")(function* (
  distro: string | null,
  windowsStateDir: string,
) {
  const result = yield* runWslCommand(buildWslSessionPointerArgs(distro, windowsStateDir), "");
  if (result.exitCode === 0) return;
  yield* Effect.logWarning("Could not share the Codeitoris session with WSL.", {
    distro,
    exitCode: result.exitCode,
    detail: result.stderr,
  });
});
