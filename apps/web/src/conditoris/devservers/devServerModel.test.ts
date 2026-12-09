import { describe, expect, it } from "vite-plus/test";

import {
  extensionsDue,
  formAnswers,
  groupOf,
  namesLine,
  placeLine,
  reportForm,
  resetBlock,
  restoreStage,
  serverState,
  statePill,
} from "./devServerModel";
import type { DevServerView, LeaseView, MineView, StateReport } from "./devServerSchemas";

const lease = (id: string, holder: string, extra: Partial<LeaseView> = {}): LeaseView => ({
  id,
  server: "dev-1",
  network: "alpha",
  gamemode: "survival",
  holder,
  purpose: "claims test",
  startedAt: "2026-12-09T10:00:00Z",
  expiresAt: "2026-12-09T10:30:00Z",
  capAt: "2026-12-09T12:00:00Z",
  needsExtension: false,
  waiting: [],
  ...extra,
});

const server = (extra: Partial<DevServerView> = {}): DevServerView => ({
  id: "s1",
  name: "dev-1",
  network: "alpha",
  gamemode: "survival",
  mode: "image",
  image: "ghcr.io/sample/survival:1",
  trackedImage: "ghcr.io/sample/survival:1",
  changesSinceReset: 0,
  ...extra,
});

const none: MineView = { leases: [], queued: [] };

const report = (extra: Partial<StateReport> = {}): StateReport => ({
  id: "r1",
  memberName: "Ada",
  purpose: "claims test",
  startedAt: "2026-12-09T10:00:00Z",
  endedAt: "2026-12-09T10:40:00Z",
  how: "released",
  ...extra,
});

describe("serverState", () => {
  it("tells free, yours, a teammate's and an expiring lease apart", () => {
    const yours = lease("l1", "Ada");
    const mine: MineView = { leases: [yours], queued: [] };
    expect(serverState(server(), mine).kind).toBe("free");
    expect(serverState(server({ lease: yours }), mine).kind).toBe("mine");
    expect(serverState(server({ lease: lease("l2", "Bea") }), mine).kind).toBe("teammate");
    const expiring = lease("l1", "Ada", { needsExtension: true });
    expect(serverState(server({ lease: expiring }), { leases: [expiring], queued: [] }).kind).toBe(
      "expiring",
    );
  });

  it("puts a server you wait for, by name or gamemode, under yours with your place", () => {
    const held = server({ lease: lease("l2", "Bea") });
    const place = {
      wanted: "alpha/survival",
      position: 2,
      ahead: ["Jun"],
      estimate: "About 20 minutes",
    };
    const mine: MineView = { leases: [], queued: [place] };
    const state = serverState(held, mine);
    expect(state.kind).toBe("queued");
    expect(statePill(state).label).toBe("You're #2");
    expect(groupOf(held, mine)).toBe("yours");
    expect(placeLine(place)).toBe("You're #2 for any survival server, behind Jun.");
  });

  it("shows a running reset or conversion before the lease", () => {
    const busy = server({
      lease: lease("l2", "Bea"),
      operation: {
        id: "o",
        kind: "to-local",
        by: "Bea",
        step: "copying",
        startedAt: "2026-12-09T10:00:00Z",
      },
    });
    expect(serverState(busy, none).kind).toBe("converting");
    expect(resetBlock(busy, none)).toBe("busy");
  });
});

describe("resetBlock", () => {
  it("lets you reset a free server or your own, never a teammate's", () => {
    const yours = lease("l1", "Ada");
    const mine: MineView = { leases: [yours], queued: [] };
    expect(resetBlock(server(), none)).toBeNull();
    expect(resetBlock(server({ lease: yours }), mine)).toBeNull();
    expect(resetBlock(server({ lease: lease("l2", "Bea") }), mine)).toBe("held");
    expect(resetBlock(server({ trackedImage: null }), none)).toBe("untracked");
  });
});

describe("reports", () => {
  it("reads a missing, an empty and a filled form differently", () => {
    expect(reportForm(report())).toBe("missing");
    expect(reportForm(report({ answers: { database: " ", world: null } }))).toBe("nothing");
    expect(reportForm(report({ answers: { world: "Built an arena" } }))).toBe("filled");
    expect(reportForm(report({ how: "reset", answers: { other: "Reset" } }))).toBe("reset");
  });

  it("sends blank answers as nothing reported", () => {
    expect(
      formAnswers({ database: "  ", world: "Arena at spawn ", permissions: "", other: "" }),
    ).toEqual({
      database: null,
      world: "Arena at spawn",
      permissions: null,
      other: null,
    });
  });
});

describe("lines", () => {
  it("names who waits without a long list", () => {
    expect(namesLine(["Mara"])).toBe("Mara");
    expect(namesLine(["Mara", "Jun"])).toBe("Mara and Jun");
    expect(namesLine(["Mara", "Jun", "Theo", "Ada"])).toBe("Mara, Jun and 2 more");
  });

  it("asks for an extension only on leases near their cap", () => {
    const due = lease("l1", "Ada", { needsExtension: true });
    expect(extensionsDue({ leases: [lease("l0", "Ada"), due], queued: [] })).toEqual([due]);
    expect(extensionsDue(null)).toEqual([]);
  });
});

describe("restoreStage", () => {
  const started = Date.parse("2026-12-09T10:00:00Z");
  const later = (minutes: number) => started + minutes * 60_000;

  it("follows the panel's restoring flag, then the power state", () => {
    expect(restoreStage({ state: "offline", restoring: true }, false, started, later(1))).toBe(
      "restoring",
    );
    expect(restoreStage({ state: "offline", restoring: false }, false, started, later(2))).toBe(
      "stopped",
    );
    expect(restoreStage({ state: "running", restoring: false }, false, started, later(3))).toBe(
      "started",
    );
  });

  it("says unknown when the panel can't be read, the data is old or the restore runs too long", () => {
    expect(restoreStage({}, false, started, later(1))).toBe("unknown");
    expect(restoreStage({ state: "offline", restoring: false }, true, started, later(1))).toBe(
      "unknown",
    );
    expect(restoreStage({ state: "offline", restoring: true }, false, started, later(16))).toBe(
      "unknown",
    );
  });
});
