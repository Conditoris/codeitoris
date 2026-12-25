import type { StartListView, TicketView } from "@conditoris/client/tickets";
import { describe, expect, it } from "vite-plus/test";

import { CodeitorisApiError } from "../codeitorisApi";
import {
  branchNameProblem,
  freeBranchName,
  matchesSearch,
  initialRepos,
  preselectedRepos,
  startFailure,
  startListNotice,
  startTarget,
  suggestedBranch,
  todoCount,
} from "./ticketsModel";

const ticket = (overrides: Partial<TicketView> = {}): TicketView => ({
  key: "NOR-415",
  title: "Chestshop signs lose their owner",
  network: "north",
  state: "Todo",
  stateType: "unstarted",
  updatedAt: "2026-12-09T10:00:00Z",
  ...overrides,
});

const list = (overrides: Partial<StartListView>): StartListView => ({
  state: "ready",
  tickets: [],
  ...overrides,
});

describe("todoCount", () => {
  it("counts Todo tickets, not triage or backlog, whatever the state is named", () => {
    const tickets = ["unstarted", "triage", "backlog", "unstarted"].map((stateType) =>
      ticket({ stateType, state: "Up next" }),
    );
    expect(todoCount(tickets)).toBe(2);
  });
});

describe("startListNotice", () => {
  it("says nothing when Linear is linked and read", () => {
    expect(startListNotice(list({}), 0)).toBeNull();
  });

  it("offers the link when Linear is not linked", () => {
    expect(startListNotice(list({ state: "not-linked" }), 0)?.action).toBe("link-linear");
  });

  it("offers no fix for what an admin has to do", () => {
    for (const state of ["not-connected", "links-unavailable"] as const) {
      expect(startListNotice(list({ state }), 0)?.action).toBeNull();
    }
  });

  it("says how old the tickets are when Linear stopped answering", () => {
    const notice = startListNotice(
      list({
        state: "unreachable",
        note: "Linear did not answer.",
        syncedAt: "2026-12-09T10:00:00Z",
      }),
      Date.parse("2026-12-09T10:05:00Z"),
    );
    expect(notice?.tone).toBe("warning");
    expect(notice?.description).toBe("Linear did not answer. Last read 5 minutes ago.");
  });
});

describe("branches", () => {
  it("uses Linear's branch, else the key", () => {
    expect(suggestedBranch(ticket({ branch: "rosa/nor-415-chestshop" }))).toBe(
      "rosa/nor-415-chestshop",
    );
    expect(suggestedBranch(ticket())).toBe("nor-415");
  });

  it("finds the first free name when the branch exists", () => {
    expect(freeBranchName("nor-415", new Set())).toBe("nor-415");
    expect(freeBranchName("nor-415", new Set(["nor-415", "nor-415-2"]))).toBe("nor-415-3");
  });
});

describe("repositories", () => {
  const checkout = {
    id: "1",
    workspaceRoot: "/work/chestshops",
    repositoryIdentity: { canonicalKey: "github.com/acme/chestshops" },
  };
  const folder = {
    id: "2",
    workspaceRoot: "/work/north",
    repositoryIdentity: null,
    trackedFolders: [
      { path: "/work/north/chestshops", name: "chestshops" },
      { path: "/work/north/server", name: "server" },
      { path: "/work/north/core", name: "core" },
    ],
  };
  const projects = [checkout, folder] as never as ReadonlyArray<typeof folder>;
  // The folder named `core` is a checkout of acme/maps, so its name must not decide.
  const folderRepos = [
    { folder: "/work/north/chestshops", name: "acme/chestshops" },
    { folder: "/work/north/server", name: "acme/core" },
    { folder: "/work/north/core", name: "acme/maps" },
  ];

  it("preselects every named repository, else the only one", () => {
    expect(
      preselectedRepos([
        { name: "acme/core", mentioned: true },
        { name: "acme/chestshops", mentioned: true },
        { name: "acme/maps", mentioned: false },
      ]),
    ).toEqual(["acme/core", "acme/chestshops"]);
    expect(preselectedRepos([{ name: "acme/core", mentioned: false }])).toEqual(["acme/core"]);
    expect(
      preselectedRepos([
        { name: "a/b", mentioned: false },
        { name: "c/d", mentioned: false },
      ]),
    ).toEqual([]);
  });

  it("opens one repository in its own checkout, ignoring case", () => {
    expect(startTarget(projects, ["acme/Chestshops"], [])).toEqual({
      project: checkout,
      repositories: null,
    });
  });

  it("opens several in a project folder that tracks them all", () => {
    expect(startTarget(projects, ["acme/core", "acme/chestshops"], folderRepos)).toEqual({
      project: folder,
      repositories: ["/work/north/server", "/work/north/chestshops"],
    });
    expect(startTarget(projects, ["acme/core", "acme/billing"], folderRepos)).toBeNull();
    expect(startTarget(projects, ["acme/core", "acme/chestshops"], [])).toBeNull();
  });

  it("falls back to one named repository when no project holds them all", () => {
    expect(
      initialRepos(
        [checkout] as never as ReadonlyArray<typeof folder>,
        [
          { name: "acme/core", mentioned: true },
          { name: "acme/chestshops", mentioned: true },
        ],
        [],
      ),
    ).toEqual(["acme/chestshops"]);
  });
});

describe("branchNameProblem", () => {
  it("takes the names git takes", () => {
    for (const name of ["nor-415-chestshop-signs", "feat/nor-415", "a.b", "release"]) {
      expect(branchNameProblem(name)).toBeNull();
    }
  });

  it("refuses the names git check-ref-format --branch refuses", () => {
    for (const name of [
      "",
      "@",
      "-x",
      "/x",
      "x/",
      "x.",
      "a..b",
      "a//b",
      "a@{b",
      "a b",
      "a~b",
      "a^b",
      "a:b",
      "a?b",
      "a*b",
      "a[b",
      "a\\b",
      "a\tb",
      ".x",
      "a/.x",
      "x.lock",
      "a/x.lock/b",
    ]) {
      expect(branchNameProblem(name), name).not.toBeNull();
    }
  });
});

describe("startFailure", () => {
  it("marks the list stale when the ticket closed or went away in Linear", () => {
    const closed = new CodeitorisApiError({
      status: 409,
      code: "linear.ticket-closed",
      detail: "NOR-415 is Done, so there is nothing to start.",
    });
    expect(startFailure(closed)).toEqual({
      message: "NOR-415 is Done, so there is nothing to start.",
      stale: true,
    });
  });

  it("keeps the list when Linear did not answer", () => {
    const unreachable = new CodeitorisApiError({
      status: 503,
      code: "linear.unreachable",
      detail: "Linear did not answer, so NOR-415 was not started.",
    });
    expect(startFailure(unreachable).stale).toBe(false);
  });
});

describe("matchesSearch", () => {
  it("matches every word against key, title and network", () => {
    expect(matchesSearch(ticket(), "nor chestshop")).toBe(true);
    expect(matchesSearch(ticket(), "south")).toBe(false);
  });
});
