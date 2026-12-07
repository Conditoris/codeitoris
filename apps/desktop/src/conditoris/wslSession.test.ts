// @effect-diagnostics nodeBuiltinImport:off - the pointer script runs through a real POSIX shell with a stub wslpath.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import { assert, describe, it } from "@effect/vitest";
import { WSL_SESSION_POINTER_PATH } from "@t3tools/shared/conditoris/wslSession";

import { buildWslSessionPointerArgs } from "./wslSession.ts";

const WINDOWS_STATE = "C:\\Users\\ada\\.codeitoris\\userdata";

describe("buildWslSessionPointerArgs", () => {
  it("runs as root in the chosen distro and passes both paths as arguments", () => {
    const args = buildWslSessionPointerArgs("Ubuntu", WINDOWS_STATE);
    assert.deepStrictEqual(args.slice(0, 7), ["-d", "Ubuntu", "-u", "root", "--exec", "sh", "-c"]);
    assert.deepStrictEqual(args.slice(-3), ["sh", WSL_SESSION_POINTER_PATH, WINDOWS_STATE]);
  });
});

describe("the pointer script", () => {
  // A stub wslpath goes first on PATH, which a Windows drive letter would split.
  const hasSh =
    // oxlint-disable-next-line t3code/no-global-process-runtime -- a plain test picks which shell cases this machine can run.
    NodeOS.platform() !== "win32" &&
    NodeChildProcess.spawnSync("sh", ["-c", "command -v mktemp"]).status === 0;
  const script = (() => {
    const args = buildWslSessionPointerArgs(null, WINDOWS_STATE);
    return args[args.indexOf("-c") + 1]!;
  })();

  const runWith = (wslpathOutput: string | null) => {
    const root = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "codeitoris-wsl-session-"));
    const posix = root.replaceAll("\\", "/");
    const bin = `${posix}/bin`;
    const shared = `${posix}/mnt/c/userdata`;
    const pointer = `${posix}/etc/t3code/codeitoris-session`;
    NodeFS.mkdirSync(bin, { recursive: true });
    NodeFS.mkdirSync(shared, { recursive: true });
    NodeFS.mkdirSync(NodePath.dirname(pointer), { recursive: true });
    NodeFS.writeFileSync(pointer, "/stale\n");
    NodeFS.writeFileSync(
      `${bin}/wslpath`,
      wslpathOutput === null
        ? "#!/bin/sh\nexit 1\n"
        : `#!/bin/sh\nprintf '%s\\n' "${wslpathOutput.replace("SHARED", shared)}"\n`,
      { mode: 0o755 },
    );
    const result = NodeChildProcess.spawnSync(
      "sh",
      ["-c", `PATH="${bin}:$PATH"; ${script}`, "sh", pointer, WINDOWS_STATE],
      { encoding: "utf8" },
    );
    const contents = NodeFS.existsSync(pointer) ? NodeFS.readFileSync(pointer, "utf8") : null;
    NodeFS.rmSync(root, { recursive: true, force: true });
    return { result, contents, shared };
  };

  it.skipIf(!hasSh)("writes the Linux path of the Windows state folder", () => {
    const { result, contents, shared } = runWith("SHARED");
    assert.strictEqual(result.status, 0, result.stderr);
    assert.strictEqual(contents, `${shared}\n`);
  });

  it.skipIf(!hasSh)("removes the pointer when the distro can't see Windows drives", () => {
    const { result, contents } = runWith(null);
    assert.strictEqual(result.status, 0, result.stderr);
    assert.isNull(contents);
  });
});
