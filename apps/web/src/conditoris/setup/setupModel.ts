/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { AuthorisationView } from "@conditoris/client/setup";
import type { StartListView } from "@conditoris/client/tickets";

export type SetupRowId = "github" | "app" | "linear";

/** The parts of the get-started list that say whether, and as whom, Linear is linked. */
export type LinearLink = Pick<
  StartListView,
  "state" | "linkedHandle" | "linkedName" | "linkedAvatarUrl"
>;

/** The outside account a row is linked as. */
export interface LinkedAccount {
  readonly handle: string;
  readonly name: string | null;
  readonly avatarUrl: string | null;
}

/**
 * `todo` has a button that fixes it. `waiting` needs an earlier row first, `unavailable` needs an
 * admin, and `unknown` is a check that failed.
 */
export type SetupRowStatus = "done" | "todo" | "waiting" | "unavailable" | "unknown" | "checking";

export type SetupAction = "link-github" | "authorise-app" | "link-linear";

export interface SetupRow {
  readonly id: SetupRowId;
  readonly title: string;
  /** What finishing the row unlocks, in one sentence. */
  readonly unlocks: string;
  readonly status: SetupRowStatus;
  readonly account: LinkedAccount | null;
  /** Why it cannot be done yet, or what else to know about it. */
  readonly detail: string | null;
  readonly action: { readonly kind: SetupAction; readonly label: string } | null;
}

export type Check<T> =
  | { readonly kind: "checking" }
  | { readonly kind: "failed"; readonly message: string }
  | { readonly kind: "loaded"; readonly value: T };

export interface SetupProgress {
  readonly github: Check<AuthorisationView>;
  readonly linear: Check<LinearLink>;
}

const LINKS_UNAVAILABLE = "The platform does not share linked accounts with Codeitoris yet.";

const GITHUB = {
  id: "github",
  title: "Link GitHub",
  unlocks: "Pull requests and reviews show up under your own name.",
  account: null,
} as const;
const APP = {
  id: "app",
  title: "Authorise the Codeitoris GitHub App",
  unlocks: "Sessions open pull requests as you, and you review them from Codeitoris.",
  account: null,
} as const;
const LINEAR = {
  id: "linear",
  title: "Link Linear",
  unlocks: "Tickets assigned to you show up with Start buttons.",
  account: null,
} as const;

const linkGitHub = { kind: "link-github", label: "Link GitHub" } as const;
const linkLinear = { kind: "link-linear", label: "Link Linear" } as const;
const authorise = (label: string) => ({ kind: "authorise-app", label }) as const;

const linkedAccount = (
  handle: string | null | undefined,
  name: string | null | undefined,
  avatarUrl: string | null | undefined,
): LinkedAccount | null =>
  handle == null ? null : { handle, name: name ?? null, avatarUrl: avatarUrl ?? null };

function gitHubRows(check: Check<AuthorisationView>): [SetupRow, SetupRow] {
  if (check.kind === "checking") {
    return [
      { ...GITHUB, status: "checking", detail: null, action: null },
      { ...APP, status: "checking", detail: null, action: null },
    ];
  }
  if (check.kind === "failed") {
    return [
      { ...GITHUB, status: "unknown", detail: check.message, action: linkGitHub },
      { ...APP, status: "unknown", detail: null, action: null },
    ];
  }
  const { state, linkedLogin, authorisedLogin, linkedAvatarUrl } = check.value;
  const account = linkedAccount(linkedLogin, null, linkedAvatarUrl);
  const linked = { ...GITHUB, status: "done", account, detail: null, action: null } as const;
  switch (state) {
    case "off":
      return [
        {
          ...GITHUB,
          status: "unavailable",
          detail: "An admin has not set up GitHub on this backend yet.",
          action: null,
        },
        { ...APP, status: "unavailable", detail: "Waits on the same admin step.", action: null },
      ];
    case "links-unavailable":
      return [
        { ...GITHUB, status: "unavailable", detail: LINKS_UNAVAILABLE, action: null },
        { ...APP, status: "unavailable", detail: "Waits on your GitHub link.", action: null },
      ];
    case "not-linked":
      return [
        { ...GITHUB, status: "todo", detail: null, action: linkGitHub },
        { ...APP, status: "waiting", detail: "Link GitHub first.", action: null },
      ];
    case "not-authorised":
      return [linked, { ...APP, status: "todo", detail: null, action: authorise("Authorise") }];
    case "expired":
      return [
        linked,
        {
          ...APP,
          status: "todo",
          detail: "GitHub stopped accepting your last authorisation.",
          action: authorise("Authorise again"),
        },
      ];
    case "link-changed":
      return [
        linked,
        {
          ...APP,
          status: "todo",
          detail:
            authorisedLogin == null
              ? "Your last authorisation was for a different GitHub account."
              : `Your last authorisation was for @${authorisedLogin}, not the linked account.`,
          action: authorise("Authorise again"),
        },
      ];
    case "ready":
      return [
        linked,
        {
          ...APP,
          status: "done",
          detail: authorisedLogin == null ? null : `Authorised as @${authorisedLogin}`,
          action: null,
        },
      ];
  }
}

function linearRow(check: Check<LinearLink>): SetupRow {
  switch (check.kind) {
    case "checking":
      return { ...LINEAR, status: "checking", detail: null, action: null };
    case "failed":
      return { ...LINEAR, status: "unknown", detail: check.message, action: linkLinear };
  }
  const { state, linkedHandle, linkedName, linkedAvatarUrl } = check.value;
  switch (state) {
    case "not-connected":
      return {
        ...LINEAR,
        status: "unavailable",
        detail: "An admin has not connected Linear to this backend yet.",
        action: null,
      };
    case "links-unavailable":
      return { ...LINEAR, status: "unavailable", detail: LINKS_UNAVAILABLE, action: null };
    case "not-linked":
      return { ...LINEAR, status: "todo", detail: null, action: linkLinear };
    case "ready":
    case "not-synced":
    case "unreachable":
      return {
        ...LINEAR,
        status: "done",
        account: linkedAccount(linkedHandle, linkedName, linkedAvatarUrl),
        detail: null,
        action: null,
      };
  }
}

export function setupRows(progress: SetupProgress): ReadonlyArray<SetupRow> {
  return [...gitHubRows(progress.github), linearRow(progress.linear)];
}

/** Rows the member can finish now. Rows that need an admin don't count. */
export const rowsToDo = (rows: ReadonlyArray<SetupRow>) =>
  rows.filter((row) => row.status === "todo" || row.status === "waiting");

const isChecking = (rows: ReadonlyArray<SetupRow>) => rows.some((row) => row.status === "checking");

/** Both links answered, so the rows say what is done and what is not. */
export const bothLoaded = (progress: SetupProgress) =>
  progress.github.kind === "loaded" && progress.linear.kind === "loaded";

/** Something a later read can change: a row to finish, or a check that has not answered. */
export const worthPolling = (rows: ReadonlyArray<SetupRow>) =>
  rows.some((row) => row.status !== "done" && row.status !== "unavailable");

/** What this machine remembers about the step for one backend. */
export interface SetupMemory {
  /** Rows that were done when the step last closed or was last checked. */
  readonly done: ReadonlyArray<SetupRowId>;
}

/**
 * Whether a sign-in should show the step: the first time, when anything is left to do, and after
 * that only when a link that was done has gone.
 */
export function shouldShowStep(memory: SetupMemory | null, rows: ReadonlyArray<SetupRow>) {
  if (isChecking(rows)) return false;
  const open = rowsToDo(rows);
  if (open.length === 0) return false;
  if (memory === null) return true;
  return open.some((row) => memory.done.includes(row.id));
}

export const rememberRows = (rows: ReadonlyArray<SetupRow>): SetupMemory => ({
  done: rows.filter((row) => row.status === "done").map((row) => row.id),
});

/**
 * The dashboard's account links page, at one provider. The backend names the dashboard only by
 * its authorize page, so the links page is taken from the same origin.
 */
export function accountLinksUrl(authorizeUrl: string, provider: "github" | "linear"): string {
  const url = new URL("/account/links", new URL(authorizeUrl).origin);
  url.searchParams.set("provider", provider);
  return url.href;
}
