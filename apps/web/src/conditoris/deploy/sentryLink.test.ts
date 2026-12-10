import { describe, expect, it } from "vite-plus/test";

import { isSentryLink } from "./SentrySignal";

describe("Sentry links", () => {
  it("opens only https pages on Sentry's domain", () => {
    expect(isSentryLink("https://sentry.io/issues/1/")).toBe(true);
    expect(isSentryLink("https://team.sentry.io/issues/1/")).toBe(true);
    expect(isSentryLink("http://sentry.io/issues/1/")).toBe(false);
    expect(isSentryLink("https://sentry.io.example.com/")).toBe(false);
    expect(isSentryLink("https://user:pw@sentry.io/")).toBe(false);
    expect(isSentryLink("javascript:alert(1)")).toBe(false);
  });
});
