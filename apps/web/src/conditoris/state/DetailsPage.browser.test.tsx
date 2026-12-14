import type { CodeitorisStatus } from "@conditoris/client/localApi";
import type { StateView } from "@conditoris/client/state";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "../../index.css";
import { render } from "../../../test/render";

const state = vi.hoisted(() => ({
  views: {} as Record<string, StateView>,
  asked: [] as string[],
}));

vi.mock(import("~/components/ui/sidebar"), async (original) => ({
  ...(await original()),
  SidebarInset: (({ children }: { children: ReactNode }) => <main>{children}</main>) as never,
}));
vi.mock(import("../memberAccess"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    loadMemberAccess: async () => {
      const networks = [{ slug: "north", displayName: "North", capability: "view" as const }];
      return { access: actual.memberAccess(networks, []), networks, projects: [] };
    },
  };
});
vi.mock(import("./stateApi"), async (original) => ({
  ...(await original()),
  stateApi: {
    view: async (project: string) => {
      state.asked.push(project);
      return state.views[project]!;
    },
  },
}));

import { useCodeitorisStatusStore } from "../codeitorisStatusStore";
import { DetailsPage } from "./DetailsPage";

const signedIn: CodeitorisStatus = {
  backendUrl: "https://backend.example.com",
  account: { state: "signed-in", session: null },
  reachability: { reachable: true, checkedAt: "2026-01-01T00:00:00.000Z" },
  signIn: { phase: "idle" },
};

const base: StateView = {
  project: "north",
  displayName: "North",
  builtAt: "2026-12-09T10:00:00Z",
  listening: false,
  gamemodesRunning: 0,
  gamemodes: 2,
  serversReporting: 0,
  servers: 0,
  production: [],
  staging: [],
  problems: [],
  recent: [
    {
      id: "e1",
      network: "north",
      kind: "learning.vetoed",
      at: "2026-12-09T09:00:00Z",
      text: "learning vetoed for North: shop reloads itself",
      why: "It needs /shop reload prices.",
      repos: [],
      servers: [],
      ref: "l7",
    },
  ],
  pullRequestsConnected: false,
  merged: [],
  waitingInDev: [],
  ticketsConnected: false,
  upcoming: [],
  brief: {
    text: "Network state: North.",
    tokens: 12,
    budget: 400,
    builtAt: "2026-12-09T10:00:00Z",
  },
};

const live: StateView = {
  ...base,
  listening: true,
  gamemodesRunning: 1,
  serversReporting: 1,
  servers: 2,
  problems: ["survival-02 has not reported for 14 minutes"],
  production: [
    {
      name: "survival",
      environment: "production",
      commit: "a91c4e2ff00",
      commitMessage: "Shop refunds through EconomyTransaction",
      since: "2026-12-09T09:58:00Z",
      reporting: 1,
      known: 2,
      mixed: false,
      servers: [
        {
          name: "survival-01",
          environment: "production",
          group: "survival",
          image: "survival",
          tag: "latest",
          digest: "sha256:abc",
          commit: "a91c4e2ff00",
          commitMessage: "Shop refunds through EconomyTransaction",
          status: "running",
          players: 4,
          heardAt: "2026-12-09T10:00:00Z",
          silent: false,
        },
        {
          name: "survival-02",
          environment: "production",
          group: "survival",
          image: "survival",
          tag: "latest",
          digest: "sha256:abc",
          commit: "a91c4e2ff00",
          commitMessage: "Shop refunds through EconomyTransaction",
          status: "running",
          players: 0,
          heardAt: "2026-12-09T09:40:00Z",
          silent: true,
        },
      ],
    },
  ],
};

function renderWith(views: Record<string, StateView>) {
  state.views = views;
  state.asked = [];
  useCodeitorisStatusStore.setState({ status: signedIn, loadError: null });
  return render(<DetailsPage />, { router: "/state/details" });
}

describe("DetailsPage", () => {
  it("says live versions wait on the heartbeat listener, and leaves out placeholders' data", async () => {
    await using _screen = await renderWith({ north: base });
    await expect
      .element(page.getByRole("heading", { name: "Codeitoris is not reading heartbeats yet" }))
      .toBeVisible();
    await expect
      .element(page.getByText(/Live versions appear once the heartbeat listener is configured/))
      .toBeVisible();
    await expect
      .element(page.getByText("Linear tickets show here once Codeitoris reads them."))
      .toBeVisible();
    expect(state.asked).toEqual(["north"]);
  });

  it("links a vetoed learning to the Learnings page", async () => {
    await using _screen = await renderWith({ north: base });
    const link = page.getByRole("link", { name: "Open learning" });
    await expect.element(link).toHaveAttribute("href", "/learnings?learning=l7");
    await expect.element(page.getByText("It needs /shop reload prices.")).toBeVisible();
  });

  it("shows what runs, with silent servers and problems", async () => {
    await using _screen = await renderWith({ north: live });
    await expect
      .element(page.getByRole("heading", { name: "Production is up, with one problem" }))
      .toBeVisible();
    const production = page.getByRole("list", { name: "Production" });
    await expect.element(production.getByText("a91c4e2")).toBeVisible();
    await expect.element(production.getByText("survival-02 silent")).toBeVisible();
    await expect
      .element(page.getByText("survival-02 has not reported for 14 minutes"))
      .toBeVisible();
  });

  it("lists dev servers in use with a link to them", async () => {
    await using _screen = await renderWith({
      north: {
        ...base,
        heldDevServers: ["dev-1 (survival) held by Ada since 12-09 14:02: claims test"],
      },
    });
    await expect
      .element(page.getByRole("list", { name: "Dev servers in use" }).getByText(/held by Ada/))
      .toBeVisible();
    await expect.element(page.getByRole("link", { name: "Open dev servers" })).toBeVisible();
  });

  it("switches to shared code from the picker", async () => {
    const shared: StateView = {
      ...base,
      project: "global",
      displayName: "Shared code",
      recent: [],
    };
    await using _screen = await renderWith({ north: base, global: shared });
    await userEvent.click(page.getByRole("combobox", { name: "Network" }));
    await userEvent.click(page.getByRole("option", { name: "Shared code" }));
    await expect
      .element(page.getByRole("heading", { name: "What changed in shared code" }))
      .toBeVisible();
    expect(state.asked).toContain("global");
  });
});
