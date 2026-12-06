// @effect-diagnostics nodeBuiltinImport:off
import * as NodeChildProcess from "node:child_process";
import * as NodeURL from "node:url";
import { expect, it } from "vite-plus/test";

it("skips the server compile cache for Windows targets on a Windows host", () => {
  const hook = NodeURL.fileURLToPath(
    new URL("./prepare-server-compile-cache.cjs", import.meta.url),
  );
  const result = NodeChildProcess.spawnSync(
    process.execPath,
    [
      "-e",
      `Object.defineProperty(process, "platform", { value: "win32" });
       Object.defineProperty(process, "arch", { value: "x64" });
       require(${JSON.stringify(hook)})({ electronPlatformName: "win32", arch: 1 }).catch(error => { console.error(error); process.exitCode = 1; });`,
    ],
    { encoding: "utf8", env: { ...process.env, T3CODE_DESKTOP_UNTRUSTED_BUNDLE: "" } },
  );
  expect(result.status, result.stderr).toBe(0);
  expect(result.stdout).toContain("Skipping Windows");
});
