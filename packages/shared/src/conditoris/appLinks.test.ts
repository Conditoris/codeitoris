import { describe, expect, it } from "vite-plus/test";

import { promptLinkAppPath } from "../promptLinks.ts";

describe("summary deep links", () => {
  it("opens the summary page for a link from the redirect page", () => {
    expect(promptLinkAppPath("codeitoris://app/summaries/7Kq2xVbN-p_4")).toBe(
      "/summaries/7Kq2xVbN-p_4",
    );
    expect(promptLinkAppPath("codeitoris-dev://app/summaries/abc123/")).toBe("/summaries/abc123");
  });

  it("refuses ids with anything but letters, digits, dashes and underscores", () => {
    expect(promptLinkAppPath("codeitoris://app/summaries/abc%2F..")).toBeNull();
    expect(promptLinkAppPath("codeitoris://app/summaries/abc/extra")).toBeNull();
    expect(promptLinkAppPath("codeitoris://app/summaries/")).toBeNull();
    expect(promptLinkAppPath(`codeitoris://app/summaries/${"a".repeat(65)}`)).toBeNull();
  });

  it("ignores other app routes and hosts", () => {
    expect(promptLinkAppPath("codeitoris://app/welcome")).toBeNull();
    expect(promptLinkAppPath("codeitoris://other/summaries/abc")).toBeNull();
    expect(promptLinkAppPath("https://example.com/summaries/abc")).toBeNull();
  });
});
