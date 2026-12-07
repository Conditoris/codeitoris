import type { CodeitorisStatus } from "@conditoris/client/localApi";
import type { SessionView } from "@conditoris/client/schemas";
import { describe, expect, it } from "vite-plus/test";

import { latestNoticeTime, noticeToasts, sessionEndedNow } from "./signInNotices";

function notice(id: string, createdAt: string, revokedAt: string | null = null): SessionView {
  return {
    id,
    deviceLabel: `laptop-${id}`,
    createdAt,
    lastUsedAt: createdAt,
    member: { id: "m1", accountId: "acc1", displayName: "Ada" },
    revokedAt,
  };
}

describe("noticeToasts", () => {
  it("lists unseen sign-ins oldest first", () => {
    const toasts = noticeToasts(
      [
        notice("b", "2026-01-02T00:00:00Z"),
        notice("a", "2026-01-01T00:00:00Z"),
        notice("c", "2026-01-03T00:00:00Z", "2026-01-03T01:00:00Z"),
      ],
      new Set(["b"]),
      (iso) => iso,
    );
    expect(toasts.map((toast) => toast.id)).toEqual(["a", "c"]);
    expect(toasts[0]?.title).toBe("New sign-in on laptop-a");
    expect(toasts[0]?.description).toContain("If that wasn't you");
    expect(toasts[1]?.description).toContain("has since signed out");
  });
});

describe("latestNoticeTime", () => {
  it("returns the newest createdAt or null", () => {
    expect(latestNoticeTime([])).toBeNull();
    expect(
      latestNoticeTime([notice("a", "2026-01-01T00:00:00Z"), notice("b", "2026-01-05T00:00:00Z")]),
    ).toBe("2026-01-05T00:00:00Z");
  });
});

describe("sessionEndedNow", () => {
  const signedIn: CodeitorisStatus = {
    backendUrl: "https://backend.example.com",
    account: { state: "signed-in", session: null },
    reachability: null,
    signIn: { phase: "idle" },
  };
  const ended: CodeitorisStatus = {
    ...signedIn,
    account: { state: "signed-out", endedReason: "The session expired." },
  };

  it("reports the reason only on the change from signed in", () => {
    expect(sessionEndedNow(signedIn, ended)).toBe("The session expired.");
    expect(sessionEndedNow(ended, ended)).toBeNull();
    expect(sessionEndedNow(null, ended)).toBeNull();
    expect(
      sessionEndedNow(signedIn, {
        ...signedIn,
        account: { state: "signed-out", endedReason: null },
      }),
    ).toBeNull();
  });
});
