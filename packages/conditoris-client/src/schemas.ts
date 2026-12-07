import * as Schema from "effect/Schema";

/** Response and request bodies of the backend's `/v1/auth` routes. Timestamps are ISO-8601. */

export const MemberView = Schema.Struct({
  id: Schema.String,
  accountId: Schema.String,
  displayName: Schema.String,
});
export type MemberView = typeof MemberView.Type;

/** One signed-in machine. Never carries its token. */
export const SessionView = Schema.Struct({
  id: Schema.String,
  deviceLabel: Schema.String,
  createdAt: Schema.String,
  lastUsedAt: Schema.String,
  member: MemberView,
  current: Schema.optionalKey(Schema.Boolean),
  revokedAt: Schema.optionalKey(Schema.NullOr(Schema.String)),
});
export type SessionView = typeof SessionView.Type;

/** The answer to a sign-in. The token is shown once; the backend keeps only its hash. */
export const IssuedSession = Schema.Struct({
  token: Schema.String,
  session: SessionView,
});
export type IssuedSession = typeof IssuedSession.Type;

export interface SignInRequest {
  readonly code: string;
  readonly codeVerifier: string;
  readonly redirectUri: string;
  readonly deviceLabel: string;
}

/**
 * Where the browser signs in. The fork ships no platform address or client id, so it asks the
 * backend it was pointed at.
 */
export const SignInConfig = Schema.Struct({
  authorizeUrl: Schema.String,
  /** Where the backend redeems the code. The desktop never calls it. */
  tokenUrl: Schema.String,
  clientId: Schema.String,
  scopes: Schema.Array(Schema.String),
  /** The loopback address the platform accepts. Without a port, any port is accepted. */
  redirectUri: Schema.String,
});
export type SignInConfig = typeof SignInConfig.Type;
