import * as Schema from "effect/Schema";

/**
 * Bodies of the backend's `/v1/github/authorization` routes, which the "Finish setting up" step
 * reads to tell whether the member linked GitHub and authorised the Codeitoris App.
 */

/**
 * `off` while the backend has no App credentials; `links-unavailable` while the platform reports
 * no linked accounts; `not-linked` without a linked GitHub account; `expired` and `link-changed`
 * ask the member to authorise again.
 */
export const AuthorisationState = Schema.Literals([
  "off",
  "links-unavailable",
  "not-linked",
  "not-authorised",
  "expired",
  "link-changed",
  "ready",
]);
export type AuthorisationState = typeof AuthorisationState.Type;

export const AuthorisationView = Schema.Struct({
  state: AuthorisationState,
  /** The GitHub account linked on the platform. */
  linkedLogin: Schema.optionalKey(Schema.NullOr(Schema.String)),
  /** The GitHub account the stored token acts as. */
  authorisedLogin: Schema.optionalKey(Schema.NullOr(Schema.String)),
  linkedAvatarUrl: Schema.optionalKey(Schema.NullOr(Schema.String)),
});
export type AuthorisationView = typeof AuthorisationView.Type;

/** The GitHub page to open in the browser. Good once, for 10 minutes. */
export const AuthorisationStart = Schema.Struct({ authorizeUrl: Schema.String });
export type AuthorisationStart = typeof AuthorisationStart.Type;
