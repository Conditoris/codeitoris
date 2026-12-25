// @effect-diagnostics nodeBuiltinImport:off -- the bridge runs outside the Effect runtime, like launcher.ts.
import * as NodeChildProcess from "node:child_process";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import { windowsSystem32Path } from "@t3tools/shared/windowsSystem";

const REPOSITORY = "Conditoris/testpilot";
const ARCHIVE = "testpilot-launcher.zip";
/** The archive's only top-level folder. */
const ARCHIVE_FOLDER = "testpilot";

/** The launcher's own home folder, by the same rule as its `LauncherHome`. */
function testPilotHome(env: NodeJS.ProcessEnv): string | null {
  const configured = env.TESTPILOT_HOME?.trim();
  if (configured) return configured;
  const localAppData = env.LOCALAPPDATA?.trim();
  return localAppData ? NodePath.join(localAppData, "TestPilot") : null;
}

/** Where Codeitoris puts the launcher it installs, whether or not it is there yet. */
export function managedLauncherPath(env: NodeJS.ProcessEnv): string | null {
  const home = testPilotHome(env);
  return home === null ? null : NodePath.join(home, "launcher", "bin", "testpilot.bat");
}

export type RunTool = (
  file: string,
  args: ReadonlyArray<string>,
  options: { readonly env: NodeJS.ProcessEnv; readonly signal: AbortSignal },
) => Promise<void>;

const runTool: RunTool = (file, args, options) =>
  new Promise((resolve, reject) => {
    NodeChildProcess.execFile(
      file,
      [...args],
      { env: options.env, signal: options.signal, windowsHide: true },
      (error, _stdout, stderr) => {
        if (error === null) resolve();
        else reject(Object.assign(error, { stderr }));
      },
    );
  });

function downloadFailure(error: unknown): string {
  const { code, stderr } = error as { readonly code?: unknown; readonly stderr?: string };
  if (code === "ENOENT") {
    return "Codeitoris downloads TestPilot with the GitHub CLI. Install it from cli.github.com, run `gh auth login`, then try again.";
  }
  const output = stderr?.trim() ?? "";
  if (/gh auth login|HTTP 401/i.test(output)) {
    return "The GitHub CLI is signed out. Run `gh auth login`, then try again.";
  }
  if (/not found|HTTP 404|could not resolve/i.test(output)) {
    return `The GitHub CLI found no TestPilot release. Check that your GitHub account can open ${REPOSITORY} and that it has a release.`;
  }
  return output.split(/\r?\n/).at(-1) || "The TestPilot download failed.";
}

/**
 * Downloads the latest launcher release and puts it in TestPilot's home, replacing an older one.
 * Answers why it failed, or null. The repository is private, so the download uses the GitHub CLI's
 * sign-in.
 */
export async function installLauncher(
  env: NodeJS.ProcessEnv,
  signal: AbortSignal,
  run: RunTool = runTool,
): Promise<string | null> {
  const home = testPilotHome(env);
  if (home === null) return "Windows did not say where your local app data folder is.";
  let staging: string | undefined;
  try {
    await NodeFSP.mkdir(home, { recursive: true });
    // Inside the home, so the last step is a rename on one drive.
    staging = await NodeFSP.mkdtemp(NodePath.join(home, "launcher-download-"));
    try {
      await run(
        "gh",
        ["release", "download", "--repo", REPOSITORY, "--pattern", ARCHIVE, "--dir", staging],
        { env: { ...env, GH_PROMPT_DISABLED: "1" }, signal },
      );
    } catch (error) {
      return downloadFailure(error);
    }
    await run(
      windowsSystem32Path(env, "tar.exe"),
      ["-xf", NodePath.join(staging, ARCHIVE), "-C", staging],
      { env, signal },
    );
    const unpacked = NodePath.join(staging, ARCHIVE_FOLDER);
    await NodeFSP.access(NodePath.join(unpacked, "bin", "testpilot.bat"));
    const target = NodePath.join(home, "launcher");
    await NodeFSP.rm(target, { recursive: true, force: true });
    await NodeFSP.rename(unpacked, target);
    return null;
  } catch (error) {
    return `The TestPilot launcher could not be unpacked: ${error instanceof Error ? error.message : String(error)}`;
  } finally {
    if (staging !== undefined) {
      await NodeFSP.rm(staging, { recursive: true, force: true }).catch(() => undefined);
    }
  }
}
