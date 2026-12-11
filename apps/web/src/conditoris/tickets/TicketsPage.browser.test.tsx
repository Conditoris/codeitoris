import type { CodeitorisStatus } from "@conditoris/client/localApi";
import type {
  StartListView,
  TicketDetailView,
  TicketStartView,
  TicketView,
} from "@conditoris/client/tickets";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "../../index.css";
import { render } from "../../../test/render";

const state = vi.hoisted(() => ({
  mine: null as unknown as StartListView,
  all: [] as TicketView[],
  description: null as string | null,
  localBranches: [] as string[],
  projects: [] as unknown[],
  folderRepos: [] as Array<{ folder: string; name: string }>,
  checkedCwds: [] as ReadonlyArray<string>,
  start: vi.fn<(key: string) => Promise<TicketStartView>>(),
  handleNewThread: vi.fn<(ref: unknown, options: unknown) => Promise<unknown>>(),
  openExternal: vi.fn<(url: string) => Promise<void>>(async () => undefined),
}));

vi.mock(import("~/components/ui/sidebar"), async (original) => ({
  ...(await original()),
  SidebarInset: (({ children }: { children: ReactNode }) => <main>{children}</main>) as never,
}));
vi.mock(import("./ticketsApi"), () => ({
  ticketsApi: {
    mine: async () => state.mine,
    all: async () => state.all,
    detail: async (key: string): Promise<TicketDetailView> => ({
      ticket: [...state.mine.tickets, ...state.all].find((ticket) => ticket.key === key)!,
      description: state.description,
      sessions: [],
      pullRequests: [],
      repos: [
        { name: "acme/core", mentioned: false },
        { name: "acme/chestshops", mentioned: true },
      ],
    }),
    start: (key: string) => state.start(key),
  },
}));
vi.mock(import("../setup/setupApi"), () => ({
  setupApi: {
    openAccountLinks: async (provider: string) =>
      state.openExternal(`https://dash.example.com/account/links?provider=${provider}`),
  } as never,
}));
vi.mock(import("~/localApi"), async (original) => ({
  ...(await original()),
  ensureLocalApi: (() => ({ shell: { openExternal: state.openExternal } })) as never,
}));
vi.mock(import("~/state/entities"), async (original) => ({
  ...(await original()),
  useProjects: () => state.projects as never,
}));
vi.mock(import("./takenBranches"), () => ({
  useTakenBranches: (_environment: unknown, cwds: ReadonlyArray<string>) => {
    state.checkedCwds = cwds;
    return new Set(state.localBranches);
  },
}));
vi.mock(import("../codeitorisApi"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    codeitorisApi: { ...actual.codeitorisApi, folderRepos: async () => state.folderRepos },
  };
});
vi.mock(import("~/hooks/useHandleNewThread"), async (original) => ({
  ...(await original()),
  useNewThreadHandler: (() => (ref: unknown, options: unknown) =>
    state.handleNewThread(ref, options)) as never,
}));

import { CodeitorisApiError } from "../codeitorisApi";
import { useCodeitorisStatusStore } from "../codeitorisStatusStore";
import { ticketWorktreeBranch } from "./ticketBranches";
import { TicketsPage } from "./TicketsPage";

const signedIn: CodeitorisStatus = {
  backendUrl: "https://backend.example.com",
  account: { state: "signed-in", session: null },
  reachability: { reachable: true, checkedAt: "2026-01-01T00:00:00.000Z" },
  signIn: { phase: "idle" },
};

const ticket: TicketView = {
  key: "NOR-415",
  title: "Chestshop signs lose their owner",
  network: "north",
  state: "Todo",
  stateType: "unstarted",
  branch: "nor-415-chestshop-signs",
  priority: 2,
  url: "https://linear.app/acme/issue/NOR-415",
  updatedAt: "2026-12-09T10:00:00Z",
};

const checkout = {
  id: "p1",
  environmentId: "e1",
  title: "chestshops",
  workspaceRoot: "/work/chestshops",
  repositoryIdentity: { canonicalKey: "github.com/acme/chestshops" },
};
const northFolder = {
  id: "p2",
  environmentId: "e1",
  title: "north",
  workspaceRoot: "/work/north",
  repositoryIdentity: null,
  trackedFolders: [
    { path: "/work/north/core", name: "core" },
    { path: "/work/north/chestshops", name: "chestshops" },
  ],
};

function resetState() {
  state.mine = { state: "ready", tickets: [ticket] };
  state.all = [ticket];
  state.description = "Signs forget the owner after a border shrink.";
  state.localBranches = [];
  state.projects = [checkout];
  state.folderRepos = [];
  state.checkedCwds = [];
  state.start.mockReset();
  state.handleNewThread.mockReset();
  state.openExternal.mockClear();
  useCodeitorisStatusStore.setState({ status: signedIn, loadError: null });
}

const renderPage = () => render(<TicketsPage />, { router: "/tickets" });

describe("TicketsPage", () => {
  it("offers the Linear link when Linear is not linked", async () => {
    resetState();
    state.mine = {
      state: "not-linked",
      tickets: [],
      note: "Link your Linear account on the dashboard's account links page.",
    };
    state.all = [];
    await using _screen = await renderPage();
    await expect.element(page.getByText("Link Linear to see your tickets")).toBeVisible();
    await expect.element(page.getByText("Nothing waiting for you")).not.toBeInTheDocument();
    await userEvent.click(page.getByRole("button", { name: "Link Linear" }));
    await vi.waitFor(() =>
      expect(state.openExternal).toHaveBeenCalledWith(
        "https://dash.example.com/account/links?provider=linear",
      ),
    );
  });

  it("opens on all open tickets while Linear doesn't say which are the member's", async () => {
    resetState();
    state.mine = { state: "links-unavailable", tickets: [] };
    await using _screen = await renderPage();
    await expect.element(page.getByRole("heading", { name: "All open tickets" })).toBeVisible();
    await expect.element(page.getByText("Chestshop signs lose their owner")).toBeVisible();
    await userEvent.click(page.getByRole("button", { name: "Assigned to you" }));
    await expect.element(page.getByRole("heading", { name: "Your tickets" })).toBeVisible();
    await expect.element(page.getByText("Your tickets aren't known yet")).toBeVisible();
    expect(page.getByText("Nothing waiting for you").query()).toBeNull();
  });

  it("goes back to the member's tickets once Linear is read", async () => {
    resetState();
    state.mine = { state: "not-synced", tickets: [] };
    await using _screen = await renderPage();
    await expect.element(page.getByRole("heading", { name: "All open tickets" })).toBeVisible();
    state.mine = { state: "ready", tickets: [ticket] };
    await userEvent.click(page.getByRole("button", { name: "Check again" }));
    await expect.element(page.getByRole("heading", { name: "Your tickets" })).toBeVisible();
  });

  it("keeps the list the member picked when the data reloads", async () => {
    resetState();
    state.mine = { state: "unreachable", tickets: [ticket] };
    await using _screen = await renderPage();
    await expect.element(page.getByRole("heading", { name: "Your tickets" })).toBeVisible();
    await userEvent.click(page.getByRole("button", { name: /^All open/ }));
    state.mine = { state: "ready", tickets: [ticket] };
    await userEvent.click(page.getByRole("button", { name: "Check again" }));
    await expect.element(page.getByText("Linear isn't answering")).not.toBeInTheDocument();
    await expect.element(page.getByRole("heading", { name: "All open tickets" })).toBeVisible();
  });

  it("starts a session on Linear's branch with the ticket as the first message", async () => {
    resetState();
    state.start.mockResolvedValue({
      ticket: { ...ticket, state: "In Progress", stateType: "started" },
      project: "north",
      branch: ticket.branch!,
      prompt: "NOR-415: Chestshop signs lose their owner\n\nSigns forget the owner.",
      repos: [],
    });
    state.handleNewThread.mockResolvedValue({ draftId: "d1", threadId: "t1" });
    await using _screen = await renderPage();
    await userEvent.click(page.getByRole("button", { name: "Start a session on NOR-415" }));
    await expect
      .element(page.getByRole("checkbox", { name: /^acme\/chestshops/ }))
      .toHaveAttribute("aria-checked", "true");
    await expect
      .element(page.getByRole("checkbox", { name: /^acme\/core/ }))
      .toHaveAttribute("aria-disabled", "true");
    await userEvent.click(page.getByRole("button", { name: "Start session" }));
    await vi.waitFor(() => expect(state.handleNewThread).toHaveBeenCalled());
    expect(state.start).toHaveBeenCalledWith("NOR-415");
    expect(state.handleNewThread.mock.calls[0]![1]).toEqual({
      envMode: "worktree",
      prompt: "NOR-415: Chestshop signs lose their owner\n\nSigns forget the owner.",
    });
  });

  it("names the branch for the draft only when the prompt landed in it", async () => {
    resetState();
    const prompt = "NOR-415: Chestshop signs lose their owner";
    state.start.mockResolvedValue({ ticket, project: "north", branch: "x", prompt, repos: [] });
    const { useComposerDraftStore } = await import("~/composerDraftStore");
    const original = useComposerDraftStore.getState().getComposerDraft;
    useComposerDraftStore.setState({
      getComposerDraft: ((id: string) =>
        id === "d2" ? { prompt } : original(id as never)) as never,
    });
    state.handleNewThread.mockResolvedValue({ draftId: "d2", threadId: "t2" });
    await using _screen = await renderPage();
    await userEvent.click(page.getByRole("button", { name: "Start a session on NOR-415" }));
    await userEvent.click(page.getByRole("button", { name: "Start session" }));
    await vi.waitFor(() =>
      expect(ticketWorktreeBranch("d2" as never)).toEqual({ branch: "nor-415-chestshop-signs" }),
    );
    expect(localStorage.getItem("codeitoris:ticket-branches:v1")).toContain(
      "nor-415-chestshop-signs",
    );
    useComposerDraftStore.setState({ getComposerDraft: original });
  });

  it("opens several picked repositories in a project folder that tracks them", async () => {
    resetState();
    state.projects = [checkout, northFolder];
    state.folderRepos = [
      { folder: "/work/north/core", name: "acme/core" },
      { folder: "/work/north/chestshops", name: "acme/chestshops" },
    ];
    const prompt = "NOR-415: Chestshop signs lose their owner";
    state.start.mockResolvedValue({ ticket, project: "north", branch: "x", prompt, repos: [] });
    const { useComposerDraftStore } = await import("~/composerDraftStore");
    const { getComposerDraft, setDraftThreadContext } = useComposerDraftStore.getState();
    const setContext = vi.fn();
    useComposerDraftStore.setState({
      getComposerDraft: ((id: string) =>
        id === "d3" ? { prompt } : getComposerDraft(id as never)) as never,
      setDraftThreadContext: setContext as never,
    });
    state.handleNewThread.mockResolvedValue({ draftId: "d3", threadId: "t3" });
    await using _screen = await renderPage();
    await userEvent.click(page.getByRole("button", { name: "Start a session on NOR-415" }));
    await userEvent.click(page.getByRole("checkbox", { name: /^acme\/core/ }));
    await userEvent.click(page.getByRole("button", { name: "Start session" }));
    await vi.waitFor(() =>
      expect(setContext).toHaveBeenCalledWith("d3", {
        worktreeRepositories: ["/work/north/chestshops", "/work/north/core"],
      }),
    );
    expect((state.handleNewThread.mock.calls[0]![0] as { projectId: string }).projectId).toBe("p2");
    expect(state.checkedCwds).toEqual(["/work/north/chestshops", "/work/north/core"]);
    await expect.element(page.getByRole("button", { name: "Started" })).toHaveAttribute("disabled");
    useComposerDraftStore.setState({ getComposerDraft, setDraftThreadContext });
  });

  it("asks for another branch when Linear's already exists here", async () => {
    resetState();
    state.localBranches = ["nor-415-chestshop-signs"];
    await using _screen = await renderPage();
    await userEvent.click(page.getByRole("button", { name: "Start a session on NOR-415" }));
    await expect.element(page.getByRole("button", { name: "Start session" })).toBeDisabled();
    await userEvent.click(page.getByRole("button", { name: "Use nor-415-chestshop-signs-2" }));
    await expect
      .element(page.getByRole("textbox", { name: "Branch" }))
      .toHaveValue("nor-415-chestshop-signs-2");
    await expect.element(page.getByRole("button", { name: "Start session" })).toBeEnabled();
  });

  it("says so when the ticket has no description", async () => {
    resetState();
    state.description = null;
    await using _screen = await renderPage();
    await userEvent.click(page.getByRole("button", { name: "Start a session on NOR-415" }));
    await expect.element(page.getByText("No description.")).toBeVisible();
    await expect
      .element(page.getByText(/The ticket has no description, so the first message is only/))
      .toBeVisible();
  });

  it("shows Linear's refusal of a closed ticket and reloads the list", async () => {
    resetState();
    state.start.mockImplementation(async () => {
      state.mine = { state: "ready", tickets: [] };
      throw new CodeitorisApiError({
        status: 409,
        code: "linear.ticket-closed",
        detail: "NOR-415 is Done, so there is nothing to start.",
      });
    });
    await using _screen = await renderPage();
    await userEvent.click(page.getByRole("button", { name: "Start a session on NOR-415" }));
    await userEvent.click(page.getByRole("button", { name: "Start session" }));
    await expect
      .element(page.getByText("NOR-415 is Done, so there is nothing to start."))
      .toBeVisible();
    await expect.element(page.getByText("Nothing waiting for you")).toBeVisible();
    expect(state.handleNewThread).not.toHaveBeenCalled();
  });

  it("keeps the tickets and says how old they are when Linear stops answering", async () => {
    resetState();
    state.mine = {
      state: "unreachable",
      tickets: [ticket],
      note: "Linear did not answer the last sync.",
      syncedAt: "2026-12-09T10:00:00Z",
    };
    await using _screen = await renderPage();
    await expect.element(page.getByText("Linear isn't answering")).toBeVisible();
    await expect.element(page.getByText(/Last read/)).toBeVisible();
    await expect.element(page.getByText("Chestshop signs lose their owner")).toBeVisible();
  });

  it("refuses a branch name git would refuse", async () => {
    resetState();
    await using _screen = await renderPage();
    await userEvent.click(page.getByRole("button", { name: "Start a session on NOR-415" }));
    await userEvent.fill(page.getByLabelText("Branch"), "nor 415");
    await expect.element(page.getByText(/Git won.t accept this branch name/)).toBeVisible();
    await expect
      .element(page.getByRole("button", { name: "Start session" }))
      .toHaveAttribute("disabled");
  });
});
