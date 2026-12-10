import { describe, expect, it } from "vite-plus/test";

import { isSentryLink } from "./SentrySignal";

const BASE = "https://sentry.example.com";

describe("Sentry links", () => {
  it("opens only https pages on the configured Sentry's exact origin", () => {
    expect(isSentryLink("https://sentry.example.com/issues/1/", BASE)).toBe(true);
    expect(isSentryLink("https://team.sentry.example.com/issues/1/", BASE)).toBe(false);
    expect(isSentryLink("https://sentry.example.com.evil.test/", BASE)).toBe(false);
    expect(isSentryLink("https://sentry.example.com:8443/issues/1/", BASE)).toBe(false);
    expect(isSentryLink("http://sentry.example.com/issues/1/", BASE)).toBe(false);
    expect(isSentryLink("https://user:pw@sentry.example.com/", BASE)).toBe(false);
    expect(isSentryLink("javascript:alert(1)", BASE)).toBe(false);
  });

  it("opens nothing when the backend names no Sentry", () => {
    expect(isSentryLink("https://sentry.io/issues/1/", null)).toBe(false);
    expect(isSentryLink("https://sentry.io/issues/1/", undefined)).toBe(false);
  });
});
