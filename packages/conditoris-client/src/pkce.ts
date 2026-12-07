import type { SignInConfig } from "./schemas.ts";

export interface PkcePair {
  /** 43 characters of base64url, sent to the backend with the code. */
  readonly verifier: string;
  /** SHA-256 of the verifier, sent to the platform in the authorize URL. */
  readonly challenge: string;
}

const base64Url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");

export function randomToken(byteLength = 32): string {
  return base64Url(globalThis.crypto.getRandomValues(new Uint8Array(byteLength)));
}

export async function createPkcePair(): Promise<PkcePair> {
  const verifier = randomToken(32);
  const digest = await globalThis.crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(verifier),
  );
  return { verifier, challenge: base64Url(new Uint8Array(digest)) };
}

export interface LoopbackRedirect {
  /** As the address writes it: `127.0.0.1` or `[::1]`. */
  readonly host: string;
  /** What the listener binds: `127.0.0.1` or `::1`. */
  readonly bindAddress: string;
  /** 0 when the platform accepts any port. */
  readonly port: number;
  readonly path: string;
}

/**
 * The listener the backend's `redirectUri` asks for, or null when it is not plain http on
 * 127.0.0.1 or [::1]. A browser that hands the code anywhere else could hand it to another program,
 * and the platform refuses `localhost`, whose address depends on the machine's resolver.
 */
export function loopbackRedirect(redirectUri: string): LoopbackRedirect | null {
  if (!URL.canParse(redirectUri)) return null;
  const url = new URL(redirectUri);
  if (url.protocol !== "http:" || url.username !== "" || url.password !== "") return null;
  if (url.hostname !== "127.0.0.1" && url.hostname !== "[::1]") return null;
  if (url.search !== "" || url.hash !== "") return null;
  return {
    host: url.hostname,
    bindAddress: url.hostname === "[::1]" ? "::1" : url.hostname,
    port: url.port === "" ? 0 : Number(url.port),
    path: url.pathname,
  };
}

/**
 * Whether `redirectUri` is a listener for the address the backend named: the same host and path,
 * and its port, or any port when the backend left it open.
 */
export function isReturnAddressFor(named: LoopbackRedirect, redirectUri: string): boolean {
  const actual = loopbackRedirect(redirectUri);
  return (
    actual !== null &&
    actual.host === named.host &&
    actual.path === named.path &&
    actual.port !== 0 &&
    (named.port === 0 || actual.port === named.port)
  );
}

/** An attempt's `state` as `randomToken` makes it: at least 16 random bytes in base64url. */
export const isSignInState = (state: string): boolean => /^[A-Za-z0-9_-]{22,256}$/.test(state);

export function buildAuthorizeUrl(
  config: SignInConfig,
  input: { readonly redirectUri: string; readonly state: string; readonly challenge: string },
): URL {
  const url = new URL(config.authorizeUrl);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", config.clientId);
  url.searchParams.set("redirect_uri", input.redirectUri);
  if (config.scopes.length > 0) url.searchParams.set("scope", config.scopes.join(" "));
  url.searchParams.set("state", input.state);
  url.searchParams.set("code_challenge", input.challenge);
  url.searchParams.set("code_challenge_method", "S256");
  return url;
}
