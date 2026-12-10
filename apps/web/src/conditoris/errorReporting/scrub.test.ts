import type { ErrorEvent } from "@sentry/browser";
import { describe, expect, it } from "vite-plus/test";

import { errorReportingConfig } from "./reportingConfig";
import { redactText, scrubBreadcrumb, scrubEvent, scrubFramePath, scrubUrl } from "./scrub";

const ID = "6f1c8a52-3a6b-4d6a-9b1e-2f6f3c1d9a10";
const TOKEN = "fake-test-token-not-real";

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
      data: '{"variables":{"DB_PASSWORD":"fake-panel-value"}}',
    },
    tags: { release: "codeitoris@1.2.3", member: "Ada Lovelace" },
    extra: { session: ID, attempt: "connect to 203.0.113.9 as ada@example.test" },
    contexts: { app: { panelToken: TOKEN, screen: "board" } },
    exception: {
      values: [
        {
          type: "Error",
          value:
            "Panel refused DB_PASSWORD=fake-panel-value for https://admin:fake-password@panel.example.test",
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
  "fake-panel-value",
  "fake-password",
];

describe("scrubEvent", () => {
  it("drops the person and request detail, and redacts credentials and ids from every text", () => {
    const scrubbed = scrubEvent(event());
    const sent = JSON.stringify(scrubbed);

    for (const leak of LEAKS) expect(sent).not.toContain(leak);
    expect(scrubbed.user).toEqual({ ip_address: null });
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

describe("paths", () => {
  it("reduces frame files to the page path or the bare file name", () => {
    const scrubbed = scrubEvent({
      type: undefined,
      exception: {
        values: [
          {
            type: "Error",
            stacktrace: {
              frames: [
                {
                  filename: "app:///assets/index-abc123.js?v=2",
                  abs_path: "app:///assets/index-abc123.js",
                },
                {
                  filename:
                    "file:///C:/Users/ada/AppData/Local/Programs/Codeitoris/resources/main.js",
                },
                {
                  filename: "/home/ada/codeitoris/dist/worker.js",
                  abs_path: String.raw`C:\Users\ada\code\worker.js`,
                },
              ],
            },
          },
        ],
      },
    });
    const frames = scrubbed.exception?.values?.[0]?.stacktrace?.frames ?? [];

    expect(frames.map((frame) => [frame.filename, frame.abs_path])).toEqual([
      ["app:///assets/index-abc123.js", "app:///assets/index-abc123.js"],
      ["app:///main.js", undefined],
      ["app:///worker.js", "app:///worker.js"],
    ]);
    expect(scrubFramePath("https://app.example.test/assets/chunk.js")).toBe(
      "app:///assets/chunk.js",
    );
  });

  it("takes the person's folder out of home paths in any text, either slash style and any case", () => {
    expect(redactText(String.raw`open C:\Users\ada\notes.txt failed`)).toBe(
      String.raw`open C:\Users\<user>\notes.txt failed`,
    );
    expect(redactText("open c:/users/ada/notes.txt failed")).toBe(
      "open c:/users/<user>/notes.txt failed",
    );
    expect(redactText("read /home/ada/.config and /Users/Ada/Library")).toBe(
      "read /home/<user>/.config and /Users/<user>/Library",
    );
    expect(redactText(String.raw`escaped C:\\Users\\ada\\x`)).toBe(
      String.raw`escaped C:\\Users\\<user>\\x`,
    );

    const scrubbed = scrubEvent({
      type: undefined,
      message: "crash in /home/ada/app",
      extra: { where: String.raw`C:\Users\ada\app` },
      breadcrumbs: [{ category: "navigation", message: "/Users/ada/app" }],
    });
    expect(JSON.stringify(scrubbed)).not.toContain("ada");
  });
});
