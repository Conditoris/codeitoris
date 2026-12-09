import type { CodeitorisStatus } from "@conditoris/client/localApi";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "../../index.css";
import { render } from "../../../test/render";
import type {
  DevPoolView,
  DevServerView,
  FormAnswers,
  LeaseView,
  MineView,
  StateReport,
  StatusView,
} from "./devServerSchemas";

const api = vi.hoisted(() => ({
  pool: null as unknown as DevPoolView,
  mine: { leases: [], queued: [] } as MineView,
  status: {} as Record<string, StatusView>,
  released: [] as Array<{ id: string; answers: FormAnswers }>,
  reset: [] as string[],
  left: [] as string[],
  backups: [] as string[],
}));

vi.mock(import("~/components/ui/sidebar"), async (original) => ({
  ...(await original()),
  SidebarInset: (({ children }: { children: ReactNode }) => <main>{children}</main>) as never,
}));
vi.mock(import("./devServersApi"), () => ({
  devServersApi: {
    pool: async () => api.pool,
    mine: async () => api.mine,
    server: async (name: string) => api.status[name]!,
    sync: async () => api.pool,
    reset: async (name: string) => {
      api.reset.push(name);
      return {
        id: "o1",
        kind: "reset",
        by: "Ada",
        step: "stopping",
        startedAt: "2026-12-09T10:00:00Z",
      };
    },
    extend: async () => api.mine.leases[0]!,
    leaveQueue: async (id: string) => {
      api.left.push(id);
      return { leases: [], queued: [] };
    },
    restoreBackup: async (name: string, uuid: string) => {
      api.backups.push(`restore ${name} ${uuid}`);
      api.status[name] = { ...api.status[name]!, state: "offline", restoring: true };
      return { message: `Restoring on ${name}.` };
    },
    deleteBackup: async (name: string, uuid: string) => {
      api.backups.push(`delete ${name} ${uuid}`);
      return { message: "Deleted." };
    },
    start: async (name: string) => {
      api.backups.push(`start ${name}`);
      api.status[name] = { ...api.status[name]!, state: "running", restoring: false };
      return { message: `Starting ${name}.` };
    },
    release: async (id: string, answers: FormAnswers) => {
      api.released.push({ id, answers });
      return {
        report: { id, memberName: "Ada", purpose: "", startedAt: "", endedAt: "", how: "released" },
        next: "Jun",
      };
    },
  },
}));

import { useCodeitorisStatusStore } from "../codeitorisStatusStore";
import { DevServersPage } from "./DevServersPage";
import { useMyLeasesStore } from "./myLeasesStore";

const signedIn: CodeitorisStatus = {
  backendUrl: "https://backend.example.com",
  account: { state: "signed-in", session: null },
  reachability: { reachable: true, checkedAt: "2026-01-01T00:00:00.000Z" },
  signIn: { phase: "idle" },
};

const EPOCH = Date.parse("2026-12-09T12:00:00Z");
const soon = (minutes: number) => new Date(EPOCH + minutes * 60_000).toISOString();

const lease = (id: string, holder: string, extra: Partial<LeaseView> = {}): LeaseView => ({
  id,
  server: "dev-1",
  holder,
  purpose: "claims border test",
  startedAt: soon(-30),
  expiresAt: soon(25),
  capAt: soon(90),
  needsExtension: false,
  waiting: [],
  ...extra,
});

const server = (name: string, extra: Partial<DevServerView> = {}): DevServerView => ({
  id: name,
  name,
  network: "alpha",
  gamemode: "survival",
  mode: "local",
  image: "ghcr.io/sample/jdk:21",
  trackedImage: "ghcr.io/sample/survival:7",
  changesSinceReset: 0,
  ...extra,
});

const report = (id: string, extra: Partial<StateReport> = {}): StateReport => ({
  id,
  memberName: "Theo",
  purpose: "shop test",
  startedAt: soon(-200),
  endedAt: soon(-180),
  how: "released",
  answers: { database: "Added the shop_prices table" },
  ...extra,
});

function renderWith(
  pool: DevPoolView,
  mine: MineView = { leases: [], queued: [] },
  route = "/dev-servers",
) {
  api.pool = pool;
  api.mine = mine;
  api.released = [];
  api.reset = [];
  api.left = [];
  api.backups = [];
  useCodeitorisStatusStore.setState({ status: signedIn, loadError: null });
  useMyLeasesStore.setState({ mine, loadError: null });
  return render(<DevServersPage />, { router: route });
}

const ok = (servers: ReadonlyArray<DevServerView>): DevPoolView => ({
  panel: "ok",
  lastSyncAt: soon(-1),
  servers,
  untagged: 0,
  notInPool: [],
});

describe("DevServersPage", () => {
  it("says dev servers are off without a panel", async () => {
    await using _screen = await renderWith({
      panel: "off",
      servers: [],
      untagged: 0,
      notInPool: [],
    });
    await expect.element(page.getByText("Dev servers are off")).toBeVisible();
  });

  it("keeps the last read servers when the panel is unreachable, and says why others are out", async () => {
    await using _screen = await renderWith({
      ...ok([server("dev-1")]),
      panel: "unreachable",
      error: "Connection refused.",
      untagged: 3,
      notInPool: [{ name: "dev-9", reason: "has no GAMEMODE tag" }],
    });
    await expect.element(page.getByText("Can't reach the panel")).toBeVisible();
    await expect.element(page.getByText(/Connection refused/)).toBeVisible();
    await expect.element(page.getByRole("list", { name: "Free" })).toBeVisible();
    await expect.element(page.getByText("has no GAMEMODE tag.")).toBeVisible();
    await expect.element(page.getByText(/3 panel servers have no tags/)).toBeVisible();
  });

  it("groups servers by who holds them and shows your place in line", async () => {
    const yours = lease("l1", "Ada", { server: "dev-1" });
    const place = {
      wanted: "dev-3",
      position: 2,
      ahead: ["Jun"],
      estimate: "About 40 minutes, from the last 4 leases on these servers.",
    };
    await using _screen = await renderWith(
      ok([
        server("dev-1", { lease: yours }),
        server("dev-2"),
        server("dev-3", { lease: lease("l3", "Theo", { server: "dev-3" }) }),
        server("dev-4", { lease: lease("l4", "Mara", { server: "dev-4" }) }),
      ]),
      { leases: [yours], queued: [place] },
    );
    const mineList = page.getByRole("list", { name: "Yours" });
    await expect.element(mineList.getByText("dev-1")).toBeVisible();
    await expect.element(mineList.getByText("You're #2")).toBeVisible();
    await expect.element(page.getByRole("list", { name: "Free" }).getByText("dev-2")).toBeVisible();
    await expect
      .element(page.getByRole("list", { name: "In use" }).getByText(/Mara/))
      .toBeVisible();
    await expect.element(page.getByText("You're #2 for dev-3, behind Jun.")).toBeVisible();
    await expect.element(page.getByText(/About 40 minutes/).first()).toBeVisible();
  });

  it("asks for an extension and names who waits", async () => {
    const expiring = lease("l1", "Ada", {
      needsExtension: true,
      capAt: soon(20),
      waiting: ["Mara", "Jun"],
    });
    await using _screen = await renderWith(ok([server("dev-1", { lease: expiring })]), {
      leases: [expiring],
      queued: [],
    });
    await expect
      .element(page.getByText("Mara and Jun are waiting for it.", { exact: false }).first())
      .toBeVisible();
    await expect
      .element(page.getByRole("button", { name: "Extend 2 hours" }).first())
      .toBeVisible();
  });

  it("reads reports when empty, missing a form and long", async () => {
    api.status = {
      "dev-2": { server: server("dev-2"), state: "running", reports: [] },
      "dev-5": {
        server: server("dev-5", { changesSinceReset: 6, resetSuggested: "reset" }),
        state: "running",
        reports: [
          report("r1", {
            how: "expired",
            answers: null,
            lastSeenAt: soon(-190),
            uploads: [{ path: "plugins/Claims.jar", sha256: "abcdef0123456789", bytes: 10 }],
          }),
          report("r2", { answers: {} }),
          report("r3"),
          report("r4"),
          report("r5", { how: "reset", memberName: "Ada" }),
        ],
      },
    };
    await using _screen = await renderWith(
      ok([server("dev-2"), server("dev-5")]),
      undefined,
      "/dev-servers?server=dev-2",
    );
    await expect.element(page.getByText(/No lease has left a report yet/)).toBeVisible();

    await page.getByRole("button", { name: /dev-5/ }).click();
    await expect.element(page.getByText(/No form\. Its session was last seen/)).toBeVisible();
    await expect.element(page.getByText(/plugins\/Claims\.jar\s+abcdef012345/)).toBeVisible();
    await expect.element(page.getByText("The form reports no changes.")).toBeVisible();
    await expect.element(page.getByText(/6 leases have left changes/)).toBeVisible();
    await page.getByRole("button", { name: "Show 2 older reports" }).click();
    await expect.element(page.getByText("Reset to its tracked image by Ada")).toBeVisible();
  });

  it("releases your lease with the four answers", async () => {
    const yours = lease("l1", "Ada");
    api.status = {
      "dev-1": { server: server("dev-1", { lease: yours }), state: "running", reports: [] },
    };
    await using _screen = await renderWith(
      ok([server("dev-1", { lease: yours })]),
      { leases: [yours], queued: [] },
      "/dev-servers?server=dev-1",
    );
    await page.getByRole("button", { name: "Release", exact: true }).click();
    const form = page.getByRole("form", { name: "Release dev-1" });
    await userEvent.fill(form.getByRole("textbox", { name: "World" }), "Built an arena at spawn");
    await form.getByRole("button", { name: "Release dev-1" }).click();
    await expect.element(page.getByText(/Jun has it now/)).toBeVisible();
    expect(api.released).toEqual([
      {
        id: "l1",
        answers: {
          database: null,
          world: "Built an arena at spawn",
          permissions: null,
          other: null,
        },
      },
    ]);
  });

  it("confirms a reset and refuses one on a teammate's server", async () => {
    api.status = {
      "dev-2": { server: server("dev-2"), state: "running", reports: [] },
      "dev-3": {
        server: server("dev-3", { lease: lease("l3", "Theo") }),
        state: "running",
        reports: [],
      },
    };
    await using _screen = await renderWith(
      ok([server("dev-2"), server("dev-3", { lease: lease("l3", "Theo") })]),
      undefined,
      "/dev-servers?server=dev-3",
    );
    await expect
      .element(page.getByText(/Nobody can reset a server someone else holds/))
      .toBeVisible();

    await page.getByRole("button", { name: /dev-2/ }).click();
    await page.getByRole("button", { name: "Reset to tracked image" }).click();
    await expect
      .element(page.getByText(/It then converts the server back to local mode/))
      .toBeVisible();
    expect(api.reset).toEqual([]);
    await page.getByRole("button", { name: "Reset dev-2" }).click();
    await vi.waitFor(() => expect(api.reset).toEqual(["dev-2"]));
  });

  it("leaves the queue", async () => {
    const place = { id: "q1", wanted: "alpha/survival", position: 1, estimate: "About 5 minutes." };
    await using _screen = await renderWith(ok([server("dev-1", { lease: lease("l3", "Theo") })]), {
      leases: [],
      queued: [place],
    });
    await expect.element(page.getByText("You're next for any survival server.")).toBeVisible();
    await page.getByRole("button", { name: "Leave the queue" }).first().click();
    await vi.waitFor(() => expect(api.left).toEqual(["q1"]));
    await expect
      .element(page.getByText("You're next for any survival server."))
      .not.toBeInTheDocument();
  });

  it("shows what is on a server now and restores a backup only after confirming", async () => {
    const yours = lease("l1", "Ada");
    api.status = {
      "dev-1": {
        server: server("dev-1", { lease: yours }),
        state: "running",
        reports: [],
        now: {
          mode: "local",
          image: "ghcr.io/sample/jdk:21",
          trackedImage: "ghcr.io/sample/survival:7",
          heartbeat: "survival a91c4e2, running",
          plugins: [{ path: "plugins/Claims.jar", sha256: "0123456789abcdef", bytes: 2048 }],
        },
        backups: [
          {
            uuid: "b1",
            name: "before arena",
            bytes: 52_428_800,
            successful: true,
            createdAt: soon(-60),
            completedAt: soon(-59),
          },
        ],
      },
    };
    await using _screen = await renderWith(
      ok([server("dev-1", { lease: yours })]),
      { leases: [yours], queued: [] },
      "/dev-servers?server=dev-1",
    );
    await expect.element(page.getByText("survival a91c4e2, running")).toBeVisible();
    await expect.element(page.getByText(/plugins\/Claims\.jar\s+0123456789ab/)).toBeVisible();
    await expect.element(page.getByText(/50 MB/)).toBeVisible();
    await page.getByRole("button", { name: "Restore", exact: true }).click();
    await expect.element(page.getByText(/overwrites its files with the backup/)).toBeVisible();
    expect(api.backups).toEqual([]);
    await page.getByRole("button", { name: "Restore backup" }).click();
    await expect.element(page.getByText(/Restoring "before arena"/)).toBeVisible();
    expect(api.backups).toEqual(["restore dev-1 b1"]);

    api.status["dev-1"] = { ...api.status["dev-1"]!, restoring: false };
    await expect
      .element(page.getByText(/Restored "before arena". dev-1 is stopped/), { timeout: 8_000 })
      .toBeVisible();
    await page.getByRole("button", { name: "Start", exact: true }).click();
    await expect.element(page.getByText("Starting dev-1.")).toBeVisible();
    expect(api.backups).toEqual(["restore dev-1 b1", "start dev-1"]);
  });

  it("offers no restore on a server you don't hold", async () => {
    api.status = {
      "dev-2": {
        server: server("dev-2"),
        state: "offline",
        reports: [],
        backups: [
          { uuid: "b2", name: "nightly", bytes: 10, successful: true, createdAt: soon(-60) },
        ],
      },
    };
    await using _screen = await renderWith(
      ok([server("dev-2")]),
      undefined,
      "/dev-servers?server=dev-2",
    );
    await expect
      .element(page.getByText(/Restore and delete need one of your sessions/))
      .toBeVisible();
    await expect
      .element(page.getByRole("button", { name: "Restore", exact: true }))
      .not.toBeInTheDocument();
  });
});
