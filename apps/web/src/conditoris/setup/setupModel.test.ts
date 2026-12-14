import type { AuthorisationView } from "@conditoris/client/setup";
import type { StartListState } from "@conditoris/client/tickets";
import { describe, expect, it } from "vite-plus/test";

import {
  accountLinksUrl,
  type LinearLink,
  rememberRows,
  rowsToDo,
  type SetupProgress,
  setupRows,
  shouldShowStep,
} from "./setupModel";

const progress = (
  github: AuthorisationView,
  linear: StartListState | LinearLink,
): SetupProgress => ({
  github: { kind: "loaded", value: github },
  linear: { kind: "loaded", value: typeof linear === "string" ? { state: linear } : linear },
});

const statuses = (value: SetupProgress) =>
  Object.fromEntries(setupRows(value).map((row) => [row.id, row.status]));

describe("setupRows", () => {
  it("asks for GitHub first, then the App", () => {
    expect(statuses(progress({ state: "not-linked" }, "not-linked"))).toEqual({
      github: "todo",
      app: "waiting",
      linear: "todo",
    });
    expect(statuses(progress({ state: "not-authorised", linkedLogin: "rosa" }, "ready"))).toEqual({
      github: "done",
      app: "todo",
      linear: "done",
    });
  });

  it("asks to authorise again when the token expired or belongs to another account", () => {
    for (const state of ["expired", "link-changed"] as const) {
      const app = setupRows(progress({ state, linkedLogin: "rosa" }, "ready"))[1]!;
      expect(app.status).toBe("todo");
      expect(app.action?.label).toBe("Authorise again");
    }
  });

  it("counts Linear as linked while it is unreachable or still syncing", () => {
    for (const state of ["ready", "not-synced", "unreachable"] as const) {
      expect(statuses(progress({ state: "ready" }, state)).linear).toBe("done");
    }
  });

  it("names the GitHub and Linear accounts each link is for", () => {
    const rows = setupRows(
      progress(
        {
          state: "not-authorised",
          linkedLogin: "rosa",
          linkedAvatarUrl: "https://avatars.githubusercontent.com/u/7",
        },
        {
          state: "unreachable",
          linkedHandle: "rosa.l",
          linkedName: "Rosa Lind",
          linkedAvatarUrl: null,
        },
      ),
    );
    expect(rows.map((row) => row.account)).toEqual([
      { handle: "rosa", name: null, avatarUrl: "https://avatars.githubusercontent.com/u/7" },
      null,
      { handle: "rosa.l", name: "Rosa Lind", avatarUrl: null },
    ]);
  });

  it("names no Linear account when the backend leaves it out", () => {
    expect(setupRows(progress({ state: "ready" }, "ready"))[2]?.account).toBeNull();
  });

  it("offers no button for what only an admin can fix", () => {
    const rows = setupRows(progress({ state: "off" }, "not-connected"));
    expect(rows.every((row) => row.action === null)).toBe(true);
    expect(rowsToDo(rows)).toEqual([]);
  });

  it("keeps the link button when a check failed", () => {
    const rows = setupRows({
      github: { kind: "failed", message: "Can't reach the backend." },
      linear: { kind: "failed", message: "Can't reach the backend." },
    });
    expect(rows.map((row) => row.action?.kind ?? null)).toEqual([
      "link-github",
      null,
      "link-linear",
    ]);
  });
});

describe("shouldShowStep", () => {
  const skippedLinear = setupRows(progress({ state: "ready" }, "not-linked"));

  it("shows the first time something is left", () => {
    expect(shouldShowStep(null, skippedLinear)).toBe(true);
  });

  it("stays away after a skip", () => {
    expect(shouldShowStep(rememberRows(skippedLinear), skippedLinear)).toBe(false);
  });

  it("comes back when a link that was done is gone", () => {
    const memory = rememberRows(setupRows(progress({ state: "ready" }, "ready")));
    const unlinked = setupRows(progress({ state: "not-linked" }, "ready"));
    expect(shouldShowStep(memory, unlinked)).toBe(true);
  });

  it("waits until both checks answer", () => {
    expect(
      shouldShowStep(
        null,
        setupRows({ github: { kind: "checking" }, linear: { kind: "checking" } }),
      ),
    ).toBe(false);
  });

  it("never shows when everything is linked", () => {
    expect(shouldShowStep(null, setupRows(progress({ state: "ready" }, "ready")))).toBe(false);
  });
});

describe("accountLinksUrl", () => {
  it("points at the dashboard that serves the authorize page", () => {
    expect(accountLinksUrl("https://dash.example.com/oauth/authorize?x=1", "linear")).toBe(
      "https://dash.example.com/account/links?provider=linear",
    );
  });
});
