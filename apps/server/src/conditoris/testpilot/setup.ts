import type {
  AccountsStep,
  LauncherInstallStep,
  LocalAccount,
  PrismStep,
  SignInStep,
} from "@conditoris/client/testpilot";

import { launcherFailure, type LauncherResult } from "./launcher.ts";

/** Runs one launcher command. Null when no launcher is installed. */
export type RunLauncher = (
  args: ReadonlyArray<string>,
  options?: {
    readonly onLine?: (line: string) => void;
    readonly timeoutMs?: number;
    readonly signal?: AbortSignal;
  },
) => Promise<LauncherResult | null>;

/** Installs the launcher. Answers why it failed, or null. */
export type InstallLauncher = (signal: AbortSignal) => Promise<string | null>;

type CancellableStep = "launcher" | "install" | "sign-in";

const QUICK_COMMAND_MS = 60_000;
// Prism is about 50 MB. A sign-in waits on the person, so it gets as long.
const LONG_COMMAND_MS = 15 * 60_000;
const CANCELLED = "cancelled";
const NO_LAUNCHER = "The TestPilot launcher is not installed.";
// Profile names, UUIDs and the account type are all `testpilot accounts` returns. Anything else in
// a row is dropped rather than kept, since the file it reads also holds tokens.
const PROFILE_NAME = /^[A-Za-z0-9_]{1,32}$/;
const UUID = /^[0-9a-fA-F-]{32,36}$/;

const PERCENT = /: (\d{1,3})% of ([\d.]+) MB$/;
const MEGABYTES = /: ([\d.]+) MB$/;

/** `testpilot prism status`: where Prism is, or that it is missing and which version would install. */
function parsePrismStatus(stdout: string): PrismStep {
  const field = (name: string) =>
    stdout
      .split(/\r?\n/)
      .find((line) => line.startsWith(`${name}:`))
      ?.slice(name.length + 1)
      .trim() ?? null;
  const prism = field("Prism");
  if (prism === null) {
    return { state: "failed", message: "The launcher's `prism status` printed no Prism line." };
  }
  if (prism.startsWith("not found")) return { state: "missing", pinned: field("Pinned") };
  return { state: "found", path: prism.replace(/ \([^)]*\)$/, "") };
}

/** Download progress from one line of `testpilot prism install`, or null for any other line. */
function parseProgress(
  line: string,
): { readonly percent: number | null; readonly megabytes: number | null } | null {
  const percent = PERCENT.exec(line);
  if (percent !== null) {
    return { percent: Number(percent[1]), megabytes: Number(percent[2]) };
  }
  const megabytes = MEGABYTES.exec(line);
  return megabytes === null ? null : { percent: null, megabytes: Number(megabytes[1]) };
}

/** `testpilot accounts --json`, keeping only rows that are a name, a UUID and a type. */
function parseAccounts(stdout: string): ReadonlyArray<LocalAccount> | null {
  let rows: unknown;
  try {
    rows = JSON.parse(stdout);
  } catch {
    return null;
  }
  if (!Array.isArray(rows)) return null;
  return rows.flatMap((row: unknown) => {
    if (typeof row !== "object" || row === null) return [];
    const { name, uuid, type } = row as Record<string, unknown>;
    if (typeof name !== "string" || !PROFILE_NAME.test(name)) return [];
    if (typeof uuid !== "string" || !UUID.test(uuid)) return [];
    return [{ name, uuid, microsoft: type === "MSA" }];
  });
}

/**
 * The first-run steps: install the launcher, find or install Prism Launcher, sign in to Microsoft in
 * Prism's own window, and read the accounts Prism knows. Each step runs once at a time; asking
 * again while it runs waits for the same run.
 */
export class TestPilotSetup {
  launcherInstall: LauncherInstallStep = { state: "idle" };
  prism: PrismStep = { state: "unknown" };
  signIn: SignInStep = { state: "idle" };
  accounts: AccountsStep = { state: "unknown" };
  private readonly running = new Map<string, Promise<void>>();
  private readonly cancels = new Map<CancellableStep, AbortController>();

  private readonly run: RunLauncher;
  private readonly report: (accounts: ReadonlyArray<LocalAccount>) => Promise<string | null>;
  private readonly install: InstallLauncher;

  constructor(
    run: RunLauncher,
    report: (accounts: ReadonlyArray<LocalAccount>) => Promise<string | null>,
    install: InstallLauncher,
  ) {
    this.run = run;
    this.report = report;
    this.install = install;
  }

  /** The accounts read last, for the bridge to find an account's UUID. */
  get knownAccounts(): ReadonlyArray<LocalAccount> {
    return this.accounts.state === "loaded" ? this.accounts.accounts : [];
  }

  private once(key: string, work: () => Promise<void>): Promise<void> {
    const pending = this.running.get(key);
    if (pending !== undefined) return pending;
    const started = work().finally(() => this.running.delete(key));
    this.running.set(key, started);
    return started;
  }

  /** Runs a long command that the person can cancel and that ends after LONG_COMMAND_MS. */
  private async runCancellable(
    key: "install" | "sign-in",
    args: ReadonlyArray<string>,
    onLine?: (line: string) => void,
  ): Promise<{
    readonly result: LauncherResult | null;
    readonly ended: "cancelled" | "timeout" | null;
  }> {
    const controller = new AbortController();
    this.cancels.set(key, controller);
    try {
      const result = await this.run(args, {
        timeoutMs: LONG_COMMAND_MS,
        signal: controller.signal,
        ...(onLine === undefined ? {} : { onLine }),
      }).catch((error: unknown) => failedRun(error));
      const ended = controller.signal.aborted
        ? "cancelled"
        : result?.killed === true
          ? "timeout"
          : null;
      return { result, ended };
    } finally {
      this.cancels.delete(key);
    }
  }

  /** Stops a running download or sign-in. False when that step is not running. */
  cancel(key: CancellableStep): boolean {
    const controller = this.cancels.get(key);
    controller?.abort(CANCELLED);
    return controller !== undefined;
  }

  /** Installs the launcher, then Prism when it is missing, so one click leaves only the sign-in. */
  installLauncher(): Promise<void> {
    return this.once("launcher", async () => {
      this.launcherInstall = { state: "installing" };
      const controller = new AbortController();
      this.cancels.set("launcher", controller);
      const timeout = AbortSignal.timeout(LONG_COMMAND_MS);
      const failure = await this.install(AbortSignal.any([controller.signal, timeout])).finally(
        () => this.cancels.delete("launcher"),
      );
      if (failure !== null) {
        this.launcherInstall = {
          state: "failed",
          message: controller.signal.aborted
            ? "You stopped the download."
            : timeout.aborted
              ? "The download took over 15 minutes, so Codeitoris stopped it."
              : failure,
        };
        return;
      }
      this.launcherInstall = { state: "idle" };
      await this.checkPrism();
      if (this.prism.state === "missing") await this.installPrism();
    });
  }

  /** Looks for Prism without installing it, and reads the accounts once it is found. */
  checkPrism(): Promise<void> {
    return this.once("check", async () => {
      if (this.prism.state === "installing") return;
      this.prism = { state: "checking" };
      const result = await this.run(["prism", "status"], { timeoutMs: QUICK_COMMAND_MS }).catch(
        (error: unknown) => failedRun(error),
      );
      if (result === null) {
        this.prism = { state: "unknown" };
        return;
      }
      this.prism =
        result.code === 0
          ? parsePrismStatus(result.stdout)
          : {
              state: "failed",
              message: launcherFailure(result, "`testpilot prism status` failed."),
            };
      if (this.prism.state === "found") await this.refreshAccounts();
    });
  }

  installPrism(): Promise<void> {
    return this.once("install", async () => {
      this.prism = { state: "installing", percent: null, megabytes: null };
      const { result, ended } = await this.runCancellable(
        "install",
        ["prism", "install"],
        (line) => {
          const progress = parseProgress(line);
          if (progress !== null && this.prism.state === "installing") {
            this.prism = { state: "installing", ...progress };
          }
        },
      );
      if (ended !== null) {
        this.prism = {
          state: "failed",
          message:
            ended === "cancelled"
              ? "You stopped the download."
              : "The download took over 15 minutes, so Codeitoris stopped it.",
        };
        return;
      }
      if (result === null || result.code !== 0) {
        this.prism = {
          state: "failed",
          message:
            result === null ? NO_LAUNCHER : launcherFailure(result, "The Prism download failed."),
        };
        return;
      }
      this.prism = { state: "unknown" };
      await this.checkPrism();
    });
  }

  /**
   * Opens Prism's window and waits for the person to close it. An account that was not there
   * before means the sign-in worked. None means they closed the window first.
   */
  startSignIn(): Promise<void> {
    return this.once("sign-in", async () => {
      if (this.accounts.state !== "loaded") await this.refreshAccounts();
      const before = new Set(this.knownAccounts.map((account) => account.uuid));
      this.signIn = { state: "open" };
      const { result, ended } = await this.runCancellable("sign-in", ["login"]);
      if (ended === "cancelled") {
        await this.refreshAccounts();
        this.signIn = { state: "cancelled" };
        return;
      }
      if (ended === "timeout") {
        this.signIn = {
          state: "failed",
          message: "Prism stayed open over 15 minutes, so Codeitoris closed it.",
        };
        return;
      }
      if (result === null || result.code !== 0) {
        this.signIn = {
          state: "failed",
          message: result === null ? NO_LAUNCHER : launcherFailure(result, "Prism did not open."),
        };
        return;
      }
      if (result.stderr.some((line) => line.includes("already open"))) {
        this.signIn = { state: "already-open" };
        return;
      }
      await this.refreshAccounts();
      const added = this.knownAccounts.filter((account) => !before.has(account.uuid));
      this.signIn =
        added.length === 0
          ? { state: "cancelled" }
          : { state: "added", names: added.map((account) => account.name) };
    });
  }

  /** Reads the accounts and reports them to the backend. */
  refreshAccounts(): Promise<void> {
    return this.once("accounts", async () => {
      if (this.accounts.state !== "loaded") this.accounts = { state: "loading" };
      const result = await this.run(["accounts", "--json"], { timeoutMs: QUICK_COMMAND_MS }).catch(
        (error: unknown) => failedRun(error),
      );
      if (result === null || result.code !== 0) {
        this.accounts = {
          state: "failed",
          message:
            result === null
              ? NO_LAUNCHER
              : launcherFailure(result, "The accounts could not be read."),
        };
        return;
      }
      const accounts = parseAccounts(result.stdout);
      if (accounts === null) {
        this.accounts = {
          state: "failed",
          message: "The launcher's account list was not the JSON Codeitoris expects.",
        };
        return;
      }
      this.accounts = { state: "loaded", accounts, reportError: null };
      const reportError = await this.report(accounts);
      if (this.accounts.state === "loaded" && this.accounts.accounts === accounts) {
        this.accounts = { ...this.accounts, reportError };
      }
    });
  }
}

function failedRun(error: unknown): LauncherResult {
  const message = error instanceof Error ? error.message : String(error);
  return {
    code: null,
    killed: false,
    stdout: "",
    stderr: [`The launcher could not run: ${message}`],
  };
}
