import { describe, expect, it } from "vite-plus/test";

import { buildAuthorizeUrl, createPkcePair } from "./pkce.ts";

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

describe("buildAuthorizeUrl", () => {
  it("asks for a code with PKCE and the loopback redirect", () => {
    const url = buildAuthorizeUrl(
      {
        authorizationEndpoint: "https://platform.example.com/oauth/authorize?prompt=none",
        clientId: "client-1",
        scopes: ["openid", "links"],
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
