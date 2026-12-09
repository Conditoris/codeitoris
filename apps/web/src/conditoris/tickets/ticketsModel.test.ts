import type { StartListView, TicketView } from "@conditoris/client/tickets";
import { describe, expect, it } from "vite-plus/test";

import { CodeitorisApiError } from "../codeitorisApi";
import {
  freeBranchName,
  matchesSearch,
  preselectedRepo,
  projectsForRepo,
  startFailure,
  startListNotice,
  suggestedBranch,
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
  it("preselects the first named repository, else the only one", () => {
    expect(
      preselectedRepo([
        { name: "acme/core", mentioned: false },
        { name: "acme/chestshops", mentioned: true },
      ]),
    ).toBe("acme/chestshops");
    expect(preselectedRepo([{ name: "acme/core", mentioned: false }])).toBe("acme/core");
    expect(
      preselectedRepo([
        { name: "a/b", mentioned: false },
        { name: "c/d", mentioned: false },
      ]),
    ).toBeNull();
  });

  it("matches local projects by owner and name, ignoring case", () => {
    const projects = [
      { id: "1", repositoryIdentity: { canonicalKey: "github.com/acme/chestshops" } },
      { id: "2", repositoryIdentity: null },
    ];
    expect(projectsForRepo(projects as never, "acme/Chestshops").map((p) => p.id)).toEqual(["1"]);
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
