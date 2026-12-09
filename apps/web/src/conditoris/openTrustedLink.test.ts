import { describe, expect, it } from "vite-plus/test";

import { isTrustedLink } from "./openTrustedLink";

describe("isTrustedLink", () => {
  it("takes https pages on Linear, GitHub and the dashboard", () => {
    expect(isTrustedLink("https://linear.app/north/issue/NOR-415")).toBe(true);
    expect(isTrustedLink("https://github.com/acme/core/pull/7")).toBe(true);
    expect(isTrustedLink("https://dash.example.com/account/links", "dash.example.com")).toBe(true);
  });

  it("refuses other schemes, hosts and credentials", () => {
    expect(isTrustedLink("http://github.com/acme")).toBe(false);
    expect(isTrustedLink("file:///C:/Windows/System32/calc.exe")).toBe(false);
    expect(isTrustedLink("https://github.com.evil.example/acme")).toBe(false);
    expect(isTrustedLink("https://user:pw@github.com/acme")).toBe(false);
    expect(isTrustedLink("https://dash.example.com/account/links")).toBe(false);
    expect(isTrustedLink("not a url")).toBe(false);
  });
});
