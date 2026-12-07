import { describe, expect, it } from "vite-plus/test";

import {
  buildAuthorizeUrl,
  createPkcePair,
  isReturnAddressFor,
  isSignInState,
  loopbackRedirect,
  randomToken,
} from "./pkce.ts";

describe("createPkcePair", () => {
  it("makes a 43 character verifier and its S256 challenge", async () => {
    const pair = await createPkcePair();
    expect(pair.verifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(pair.verifier));
    expect(pair.challenge).toBe(Buffer.from(digest).toString("base64url"));
  });

  it("never repeats a verifier", async () => {
    const [first, second] = await Promise.all([createPkcePair(), createPkcePair()]);
    expect(first.verifier).not.toBe(second.verifier);
  });
});

describe("loopbackRedirect", () => {
  it("takes the host, port and path of a loopback http address", () => {
    expect(loopbackRedirect("http://127.0.0.1/callback")).toEqual({
      host: "127.0.0.1",
      bindAddress: "127.0.0.1",
      port: 0,
      path: "/callback",
    });
    expect(loopbackRedirect("http://[::1]:53682/cb")).toEqual({
      host: "[::1]",
      bindAddress: "::1",
      port: 53682,
      path: "/cb",
    });
  });

  it("refuses an address off this machine or with extra parts", () => {
    for (const uri of [
      "https://127.0.0.1/callback",
      "http://example.com/callback",
      "http://localhost/callback",
      "http://user@127.0.0.1/callback",
      "http://127.0.0.1/callback?x=1",
      "not a url",
    ]) {
      expect(loopbackRedirect(uri)).toBeNull();
    }
  });
});

describe("buildAuthorizeUrl", () => {
  it("asks for a code with PKCE and the loopback redirect", () => {
    const url = buildAuthorizeUrl(
      {
        authorizeUrl: "https://platform.example.com/oauth/authorize?prompt=none",
        tokenUrl: "https://platform.example.com/oauth/token",
        clientId: "client-1",
        scopes: ["openid", "links"],
        redirectUri: "http://127.0.0.1/callback",
      },
      { redirectUri: "http://127.0.0.1:5123/callback", state: "s1", challenge: "c1" },
    );
    expect(Object.fromEntries(url.searchParams)).toEqual({
      prompt: "none",
      response_type: "code",
      client_id: "client-1",
      redirect_uri: "http://127.0.0.1:5123/callback",
      scope: "openid links",
      state: "s1",
      code_challenge: "c1",
      code_challenge_method: "S256",
    });
  });
});

describe("isReturnAddressFor", () => {
  const open = loopbackRedirect("http://127.0.0.1/callback")!;
  const pinned = loopbackRedirect("http://[::1]:53682/cb")!;

  it.each([
    [open, "http://127.0.0.1:5123/callback", true],
    [open, "http://127.0.0.1/callback", false],
    [open, "http://[::1]:5123/callback", false],
    [open, "http://127.0.0.1:5123/other", false],
    [pinned, "http://[::1]:53682/cb", true],
    [pinned, "http://[::1]:53683/cb", false],
  ])("%o accepts %s: %s", (named, redirectUri, expected) => {
    expect(isReturnAddressFor(named, redirectUri)).toBe(expected);
  });
});

describe("isSignInState", () => {
  it("accepts a fresh state and refuses short or odd ones", () => {
    expect(isSignInState(randomToken(16))).toBe(true);
    expect(isSignInState("abc")).toBe(false);
    expect(isSignInState("a".repeat(30) + "&x=1")).toBe(false);
  });
});
