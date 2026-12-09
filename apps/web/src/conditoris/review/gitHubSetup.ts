/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import * as Schema from "effect/Schema";

import { CodeitorisApiError } from "../codeitorisApi";
import type { AuthorisationView } from "./githubSchemas";

/** The dashboard page where a member links GitHub and Linear to their Conditoris account. */
export const ACCOUNT_LINKS_URL = "https://my.conditor.is/account/links";

/**
 * The one button each problem gets. `authorise` opens GitHub's authorise page, `link` opens the
 * dashboard's account links page, `sign-in` opens the Codeitoris page, `recheck` asks again.
 */
export type SetupFix = "authorise" | "link" | "sign-in" | "recheck";

export interface SetupProblem {
  readonly title: string;
  readonly description: string;
  readonly fix: SetupFix;
  readonly fixLabel: string;
}

const at = (login: string | null | undefined) => (login == null ? "" : ` (@${login})`);

/** What stands between the member and reviewing on GitHub as themselves. Null when nothing does. */
export function setupProblem(view: AuthorisationView): SetupProblem | null {
  switch (view.state) {
    case "ready":
      return null;
    case "off":
      return {
        title: "GitHub isn't set up on this backend",
        description:
          "An admin adds the Codeitoris GitHub App to the backend first. Until then there are no pull requests to review here.",
        fix: "recheck",
        fixLabel: "Check again",
      };
    case "links-unavailable":
      return {
        title: "Codeitoris can't see your linked accounts",
        description:
          "Your sign-in doesn't share linked accounts with Codeitoris, so it can't tell which GitHub account is yours. Sign out and back in on the Codeitoris page to grant it.",
        fix: "sign-in",
        fixLabel: "Open the Codeitoris page",
      };
    case "not-linked":
      return {
        title: "Link your GitHub account",
        description:
          "Codeitoris finds you on GitHub through the account links on the Conditoris dashboard. This page updates once the link is there.",
        fix: "link",
        fixLabel: "Link GitHub",
      };
    case "not-authorised":
      return {
        title: "Let Codeitoris review as you",
        description: `Reviews, replies and resolved threads go to GitHub under your own account${at(view.linkedLogin)}, so required reviews count them. Authorise the Codeitoris GitHub App once to allow it.`,
        fix: "authorise",
        fixLabel: "Authorise on GitHub",
      };
    case "expired":
      return {
        title: "Your GitHub authorisation expired",
        description: `GitHub stopped accepting it. Authorise the App again to keep reviewing as${at(view.linkedLogin) || " yourself"}.`,
        fix: "authorise",
        fixLabel: "Authorise again",
      };
    case "link-changed":
      return {
        title: "Your GitHub link changed",
        description: `You authorised as @${view.authorisedLogin ?? "another account"}, but your Conditoris account now links${at(view.linkedLogin) || " a different account"}. Authorise again as the linked account.`,
        fix: "authorise",
        fixLabel: "Authorise again",
      };
    default:
      return {
        title: "GitHub isn't ready",
        description: `The backend reports the GitHub setup as "${view.state}", which this version of Codeitoris doesn't know.`,
        fix: "recheck",
        fixLabel: "Check again",
      };
  }
}

const STATE_BY_CODE: Record<string, string> = {
  "github.off": "off",
  "github.links-unavailable": "links-unavailable",
  "github.not-linked": "not-linked",
  "github.not-authorised": "not-authorised",
  "github.authorisation-expired": "expired",
  "github.link-changed": "link-changed",
};

const isApiError = Schema.is(CodeitorisApiError);

/** The setup state a refused call names by its problem code, or null for any other failure. */
export function setupStateOfError(cause: unknown): string | null {
  if (!isApiError(cause) || cause.code === null) return null;
  return STATE_BY_CODE[cause.code] ?? null;
}

export const isNotFound = (cause: unknown) => isApiError(cause) && cause.status === 404;
