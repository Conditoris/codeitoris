/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { TestPilotStatus } from "@conditoris/client/testpilot";

export type SetupActionId =
  | "install-launcher"
  | "cancel-launcher"
  | "check"
  | "install"
  | "cancel-install"
  | "sign-in"
  | "cancel-sign-in"
  | "refresh";
export type StepStatus = "done" | "todo" | "next" | "working" | "failed";

export interface SetupStep {
  readonly id: "launcher" | "prism" | "sign-in";
  readonly title: string;
  readonly explanation: string;
  readonly status: StepStatus;
  /** What is happening or went wrong, in a line. */
  readonly detail: string | null;
  /** Download progress from 0 to 100, while Prism installs. */
  readonly progress: number | null;
  readonly action: { readonly id: SetupActionId; readonly label: string } | null;
}

function launcherStep(status: TestPilotStatus): SetupStep {
  const base = {
    id: "launcher" as const,
    title: "TestPilot launcher",
    explanation:
      "Starts the game for agents. Codeitoris downloads it with your GitHub CLI sign-in, then installs Prism Launcher if you don't have it.",
    detail: null,
    progress: null,
    action: null,
  };
  const install = status.launcherInstall;
  if (install.state === "installing") {
    return {
      ...base,
      status: "working",
      detail: "Downloading TestPilot.",
      action: { id: "cancel-launcher", label: "Stop the download" },
    };
  }
  if (status.launcherFound) return { ...base, status: "done" };
  if (install.state === "failed") {
    return {
      ...base,
      status: "failed",
      detail: install.message,
      action: { id: "install-launcher", label: "Try again" },
    };
  }
  return {
    ...base,
    status: "todo",
    action: { id: "install-launcher", label: "Install TestPilot" },
  };
}

function prismStep(status: TestPilotStatus, ready: boolean): SetupStep {
  const base = {
    id: "prism" as const,
    title: "Prism Launcher",
    explanation:
      "Prism signs in to Microsoft and starts the game. Codeitoris installs its own copy without admin rights.",
    detail: null,
    progress: null,
    action: null,
  };
  if (!ready) return { ...base, status: "next" };
  const prism = status.prism;
  switch (prism.state) {
    case "found":
      return { ...base, status: "done", detail: prism.path };
    case "unknown":
      return {
        ...base,
        status: "todo",
        action: { id: "check", label: "Look for Prism" },
      };
    case "checking":
      return { ...base, status: "working", detail: "Looking for Prism Launcher." };
    case "missing":
      return {
        ...base,
        status: "todo",
        action: {
          id: "install",
          label: prism.pinned === null ? "Install Prism" : `Install Prism ${prism.pinned}`,
        },
      };
    case "installing":
      return {
        ...base,
        status: "working",
        progress: prism.percent,
        detail:
          prism.percent === null
            ? prism.megabytes === null
              ? "Starting the download."
              : `Downloaded ${prism.megabytes.toFixed(1)} MB.`
            : `Downloading: ${prism.percent}% of ${prism.megabytes?.toFixed(1) ?? "?"} MB.`,
        action: { id: "cancel-install", label: "Stop the download" },
      };
    case "failed":
      return {
        ...base,
        status: "failed",
        detail: prism.message,
        action: { id: "install", label: "Try again" },
      };
  }
}

function signInStep(status: TestPilotStatus, ready: boolean): SetupStep {
  const microsoft =
    status.accounts.state === "loaded"
      ? status.accounts.accounts.filter((account) => account.microsoft)
      : [];
  const base = {
    id: "sign-in" as const,
    title: "Microsoft sign-in",
    explanation:
      "Sign in once in Prism's own window. Your tokens stay in Prism. Codeitoris reads only the account's name and UUID.",
    progress: null,
  };
  if (!ready) return { ...base, status: "next", detail: null, action: null };
  const signIn = status.signIn;
  const done = microsoft.length > 0;
  const more = {
    id: "sign-in" as const,
    label: done ? "Add another account" : "Open Prism to sign in",
  };
  switch (signIn.state) {
    case "open":
      return {
        ...base,
        status: "working",
        detail: "Prism is open. Add your Microsoft account there, then close Prism.",
        action: { id: "cancel-sign-in", label: "Close Prism" },
      };
    case "already-open":
      return {
        ...base,
        status: done ? "done" : "todo",
        detail: "Prism was already open, so sign in in that window. Close it when you are done.",
        action: { id: "refresh", label: "Read accounts again" },
      };
    case "cancelled":
      return {
        ...base,
        status: done ? "done" : "todo",
        detail: "No new account was added. If you closed Prism before signing in, try again.",
        action: { id: "sign-in", label: "Try again" },
      };
    case "failed":
      return {
        ...base,
        status: "failed",
        detail: signIn.message,
        action: { id: "sign-in", label: "Try again" },
      };
    case "added":
      return {
        ...base,
        status: "done",
        detail: `Signed in as ${signIn.names.join(", ")}.`,
        action: more,
      };
    case "idle":
      return { ...base, status: done ? "done" : "todo", detail: null, action: more };
  }
}

/** The first-run steps in order. A step waits until the one before it is done. */
export function setupSteps(status: TestPilotStatus): ReadonlyArray<SetupStep> {
  const launcher = launcherStep(status);
  const prism = prismStep(status, launcher.status === "done");
  return [launcher, prism, signInStep(status, prism.status === "done")];
}

/** Whether agents can start a game here: launcher, Prism and a Microsoft account. */
export function isSetUp(status: TestPilotStatus): boolean {
  return (
    status.platformSupported &&
    status.launcherFound &&
    status.prism.state === "found" &&
    status.accounts.state === "loaded" &&
    status.accounts.accounts.some((account) => account.microsoft)
  );
}

/** Whether something is running that the page should follow closely. */
export function isBusy(status: TestPilotStatus): boolean {
  return (
    status.launcherInstall.state === "installing" ||
    status.prism.state === "checking" ||
    status.prism.state === "installing" ||
    status.signIn.state === "open" ||
    status.accounts.state === "loading" ||
    status.instances.some((instance) => instance.phase === "starting")
  );
}
