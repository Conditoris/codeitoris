import type { CodeitorisStatus } from "@conditoris/client/localApi";
import { describe, expect, it } from "vite-plus/test";

import { connectionPresentation, describeAge, isSigningIn } from "./connectionPresentation";

const base: CodeitorisStatus = {
  backendUrl: "https://backend.example.com",
  account: { state: "signed-out", endedReason: null },
  reachability: { reachable: true, checkedAt: "2026-01-01T00:00:00.000Z" },
  signIn: { phase: "idle" },
};

describe("connectionPresentation", () => {
  it("shows each state with its own glyph", () => {
    const cases: ReadonlyArray<[CodeitorisStatus | null, string | null, string, string]> = [
      [null, null, "Checking", "in-progress"],
      [null, "offline", "Unavailable", "attention"],
      [{ ...base, backendUrl: null, reachability: null }, null, "Not connected", "not-started"],
      [base, null, "Not signed in", "not-started"],
      [
        { ...base, signIn: { phase: "waiting", authorizeUrl: "https://a", expiresAt: "x" } },
        null,
        "Connecting",
        "in-progress",
      ],
      [{ ...base, signIn: { phase: "exchanging" } }, null, "Connecting", "in-progress"],
      [{ ...base, account: { state: "signed-in", session: null } }, null, "Connected", "done"],
      [
        { ...base, account: { state: "signed-out", endedReason: "Revoked." } },
        null,
        "Signed out",
        "ended",
      ],
      [
        {
          ...base,
          account: { state: "signed-in", session: null },
          reachability: {
            reachable: false,
            message: "down",
            checkedAt: "x",
            lastReachableAt: null,
          },
        },
        null,
        "Unreachable",
        "attention",
      ],
    ];
    for (const [status, loadError, label, glyph] of cases) {
      expect(connectionPresentation(status, loadError)).toMatchObject({ label, glyph });
    }
  });

  it("polls fast only while a sign-in is open", () => {
    expect(isSigningIn(base)).toBe(false);
    expect(isSigningIn({ ...base, signIn: { phase: "exchanging" } })).toBe(true);
    expect(isSigningIn(null)).toBe(false);
  });
});

describe("describeAge", () => {
  const now = Date.parse("2026-01-02T12:00:00.000Z");
  it("rounds to the largest whole unit", () => {
    expect(describeAge("2026-01-02T11:59:30.000Z", now)).toBe("less than a minute ago");
    expect(describeAge("2026-01-02T11:59:00.000Z", now)).toBe("1 minute ago");
    expect(describeAge("2026-01-02T11:15:00.000Z", now)).toBe("45 minutes ago");
    expect(describeAge("2026-01-02T09:00:00.000Z", now)).toBe("3 hours ago");
    expect(describeAge("2026-01-01T12:00:00.000Z", now)).toBe("1 day ago");
  });
});
