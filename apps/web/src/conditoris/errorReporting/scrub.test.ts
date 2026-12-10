import type { ErrorEvent } from "@sentry/browser";
import { describe, expect, it } from "vite-plus/test";

import { errorReportingConfig } from "./reportingConfig";
import { redactText, scrubBreadcrumb, scrubEvent, scrubUrl } from "./scrub";

const ID = "6f1c8a52-3a6b-4d6a-9b1e-2f6f3c1d9a10";
const TOKEN = "tok_aaaaaaaaaaaaaaaa";

function event(): ErrorEvent {
  return {
    type: undefined,
    message: `Session ${ID} failed with Authorization: Bearer ${TOKEN}`,
    user: {
      id: ID,
      email: "ada@example.test",
      ip_address: "203.0.113.9",
      username: "Ada Lovelace",
    },
    server_name: "ada-laptop",
    request: {
      url: `codeitoris://app/threads/${ID}?code=one-time-code-123#top`,
      headers: { Authorization: `Bearer ${TOKEN}`, Cookie: "session=cookie-value-abc" },
      query_string: "code=one-time-code-123",
      data: '{"variables":{"DB_PASSWORD":"xxxxxxxxxxxx"}}',
    },
    tags: { release: "codeitoris@1.2.3", member: "Ada Lovelace" },
    extra: { session: ID, attempt: "connect to 203.0.113.9 as ada@example.test" },
    contexts: { app: { panelToken: TOKEN, screen: "board" } },
    exception: {
      values: [
        {
          type: "Error",
          value:
            "Panel refused DB_PASSWORD=xxxxxxxxxxxx for https://admin:pppppppp@panel.example.test",
        },
      ],
    },
    breadcrumbs: [
      { category: "console", message: `token ${TOKEN}` },
      {
        category: "fetch",
        data: {
          url: `https://backend.example.test/v1/sessions/${ID}?token=${TOKEN}`,
          status_code: 500,
        },
      },
    ],
  };
}

const LEAKS = [
  ID,
  TOKEN,
  "ada@example.test",
  "203.0.113.9",
  "Ada Lovelace",
  "ada-laptop",
  "one-time-code-123",
  "cookie-value-abc",
  "xxxxxxxxxxxx",
  "pppppppp",
];

describe("scrubEvent", () => {
  it("drops the person and request detail, and redacts credentials and ids from every text", () => {
    const scrubbed = scrubEvent(event());
    const sent = JSON.stringify(scrubbed);

    for (const leak of LEAKS) expect(sent).not.toContain(leak);
    expect(scrubbed.user).toBeUndefined();
    expect(scrubbed.request).toEqual({ url: "codeitoris://app/threads/<id>" });
    expect(scrubbed.tags).toEqual({ release: "codeitoris@1.2.3" });
    expect(scrubbed.message).toBe("Session <id> failed with Authorization: <redacted> <redacted>");
    expect(scrubbed.breadcrumbs).toEqual([
      {
        category: "fetch",
        data: { url: "https://backend.example.test/v1/sessions/<id>", status_code: 500 },
      },
    ]);
  });
});

describe("redaction", () => {
  it("keeps plain text and long names without digits", () => {
    expect(redactText("Could not load AbstractSingletonProxyFactoryBeanHolder")).toBe(
      "Could not load AbstractSingletonProxyFactoryBeanHolder",
    );
    expect(scrubUrl("https://example.test/a/b?x=1")).toBe("https://example.test/a/b");
  });

  it("drops console breadcrumbs", () => {
    expect(scrubBreadcrumb({ category: "console", message: "hello" })).toBeNull();
  });
});

describe("errorReportingConfig", () => {
  it("is off in dev builds and in builds without a DSN", () => {
    expect(
      errorReportingConfig(
        { PROD: false, VITE_CODEITORIS_SENTRY_DSN: "https://key@sentry.example.test/1" },
        "1.2.3",
      ),
    ).toBeNull();
    expect(
      errorReportingConfig({ PROD: true, VITE_CODEITORIS_SENTRY_DSN: " " }, "1.2.3"),
    ).toBeNull();
  });

  it("names the release after the app version", () => {
    expect(
      errorReportingConfig(
        { PROD: true, VITE_CODEITORIS_SENTRY_DSN: "https://key@sentry.example.test/1" },
        "1.2.3",
      ),
    ).toEqual({
      dsn: "https://key@sentry.example.test/1",
      environment: "production",
      release: "codeitoris@1.2.3",
    });
  });
});
