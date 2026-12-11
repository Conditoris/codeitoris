import type { CodeitorisStatus } from "@conditoris/client/localApi";
import type {
  RefView,
  StartPlanView,
  SummaryRowView,
  SummaryView,
} from "@conditoris/client/summaries";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import "../../index.css";
import { render } from "../../../test/render";

const api = vi.hoisted(() => ({
  rows: [] as SummaryRowView[],
  view: null as unknown,
  get: null as unknown as (id: string) => Promise<unknown>,
  list: null as unknown as (list: string) => Promise<SummaryRowView[]>,
  refresh: vi.fn<(id: string) => Promise<unknown>>(),
  plan: null as unknown as StartPlanView,
  projects: [] as unknown[],
  handleNewThread: vi.fn<(ref: unknown, options: unknown) => Promise<unknown>>(),
}));

vi.mock(import("~/components/ui/sidebar"), async (original) => ({
  ...(await original()),
  SidebarInset: (({ children }: { children: ReactNode }) => <main>{children}</main>) as never,
}));
vi.mock(import("./summariesApi"), () => ({
  summariesApi: {
    list: (list: string) => api.list(list),
    get: (id: string) => api.get(id),
    refresh: (id: string) => api.refresh(id),
    startPlan: async () => api.plan,
  } as never,
}));
vi.mock(import("../board/boardApi"), () => ({
  boardApi: { sessions: async () => [] } as never,
}));
vi.mock(import("~/state/entities"), async (original) => ({
  ...(await original()),
  useProjects: () => api.projects as never,
}));
vi.mock(import("../codeitorisApi"), async (original) => {
  const actual = await original();
  return { ...actual, codeitorisApi: { ...actual.codeitorisApi, folderRepos: async () => [] } };
});
vi.mock(import("~/hooks/useHandleNewThread"), async (original) => ({
  ...(await original()),
  useNewThreadHandler: (() => (ref: unknown, options: unknown) =>
    api.handleNewThread(ref, options)) as never,
}));

import { CodeitorisApiError } from "../codeitorisApi";
import { useCodeitorisStatusStore } from "../codeitorisStatusStore";
import { SummariesPage } from "./SummariesPage";
import { SummaryPage } from "./SummaryPage";

const signedIn: CodeitorisStatus = {
  backendUrl: "https://backend.example.com",
  account: { state: "signed-in", session: null },
  reachability: { reachable: true, checkedAt: "2026-01-01T00:00:00.000Z" },
  signIn: { phase: "idle" },
};

const LINK = "https://backend.example.com/s/7Kq2xV";

const pr = (overrides: Partial<RefView> = {}): RefView => ({
  id: "r-pr",
  kind: "pr",
  target: "acme/claims#88",
  title: "#88 Fix border particles at negative chunks",
  state: "open, approved",
  url: "https://github.com/acme/claims/pull/88",
  note: "The fix, tested on a dev server",
  ...overrides,
});

function summary(overrides: Partial<SummaryView> = {}): SummaryView {
  return {
    id: "7Kq2xV",
    link: LINK,
    topic: "Border particles at chunk edges",
    author: "Rosa",
    mine: false,
    createdAt: "2026-12-09T10:00:00Z",
    narrative: {
      text: "Particles drew one block inside claims at negative chunk coordinates.",
      writtenBy: "Rosa",
      writtenAt: "2026-12-09T10:00:00Z",
      original: true,
    },
    groups: [{ kind: "pr", label: "Pull requests", items: [pr()] }],
    hidden: 0,
    refresh: { available: true },
    ...overrides,
  };
}

const renderSummary = () =>
  render(<SummaryPage summaryId="7Kq2xV" />, { router: "/summaries/7Kq2xV" });

function resetState() {
  api.rows = [];
  api.view = summary();
  api.get = async () => api.view;
  api.list = async () => api.rows;
  api.refresh.mockReset();
  api.handleNewThread.mockReset();
  api.projects = [];
  useCodeitorisStatusStore.setState({ status: signedIn, loadError: null });
}

/** Stubs the clipboard for one test. */
function stubClipboard() {
  const writeText = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
  return { writeText, [Symbol.dispose]: () => writeText.mockRestore() };
}

describe("Summaries list", () => {
  it("says how to make a summary when there is none", async () => {
    resetState();
    await using screen = await render(<SummariesPage list="mine" />, { router: "/summaries" });
    await expect.element(screen.getByText("You haven't made a summary yet")).toBeVisible();
  });

  it("lists summaries with a copy link on each row", async () => {
    resetState();
    api.rows = [
      {
        id: "7Kq2xV",
        link: LINK,
        topic: "Border particles at chunk edges",
        author: "Rosa",
        mine: false,
        createdAt: "2026-12-09T11:00:00Z",
      },
    ];
    await using screen = await render(<SummariesPage list="recent" />, { router: "/summaries" });
    await expect.element(screen.getByText("Border particles at chunk edges")).toBeVisible();
    await expect
      .element(
        screen.getByRole("button", { name: "Copy the link to Border particles at chunk edges" }),
      )
      .toBeVisible();
  });

  it("says when the backend can't be reached", async () => {
    resetState();
    api.list = async () => {
      throw new CodeitorisApiError({ status: 502, code: null, detail: "Connection refused." });
    };
    useCodeitorisStatusStore.setState({
      status: {
        ...signedIn,
        reachability: {
          reachable: false,
          message: "down",
          checkedAt: "2026-01-01T00:00:00.000Z",
          lastReachableAt: null,
        },
      },
      loadError: null,
    });
    await using screen = await render(<SummariesPage list="recent" />, { router: "/summaries" });
    await expect.element(screen.getByText("Can't reach your team's backend")).toBeVisible();
  });

  it("shows the failure and a retry for any other error", async () => {
    resetState();
    api.list = async () => {
      throw new CodeitorisApiError({ status: 500, code: null, detail: "The list broke." });
    };
    await using screen = await render(<SummariesPage list="recent" />, { router: "/summaries" });
    await expect.element(screen.getByText("Could not load summaries")).toBeVisible();
    await expect.element(screen.getByRole("button", { name: "Try again" })).toBeVisible();
  });
});

describe("Summary page", () => {
  it("shows each item's live state and counts what the viewer can't see", async () => {
    resetState();
    api.view = summary({ hidden: 1, hiddenNote: "1 item you don't have access to" });
    await using screen = await renderSummary();
    await expect
      .element(screen.getByRole("heading", { name: "Border particles at chunk edges" }))
      .toBeVisible();
    await expect.element(screen.getByText("Approved")).toBeVisible();
    await expect.element(screen.getByText("1 item you don't have access to")).toBeVisible();
    await expect.element(screen.getByRole("button", { name: "Start a session" })).toBeVisible();
  });

  it("renders the overview's markdown", async () => {
    resetState();
    api.view = summary({
      narrative: {
        text: "Goal: fix the borders.\n\n**Where it stands**\n- Branch `fix/borders` passes\n- [Build log](https://example.com/log)\n\n**Next**\n1. Check it in game",
        writtenBy: "Rosa",
        writtenAt: "2026-12-09T10:00:00Z",
        original: true,
      },
    });
    await using screen = await renderSummary();
    const overview = screen.getByRole("region", { name: "Overview" });
    await expect.element(overview.getByText("Where it stands")).toBeVisible();
    await expect.element(overview.getByText("fix/borders")).toBeVisible();
    await expect.element(overview.getByRole("link", { name: "Build log" })).toBeVisible();
    expect(overview.getByRole("listitem").elements()).toHaveLength(3);
    expect(overview.element().textContent).not.toMatch(/\*\*|`/);
  });

  it("withholds the author's overview and offers one from what the viewer sees", async () => {
    resetState();
    api.view = summary({
      narrative: null,
      narrativeWithheld: "The author's overview covers items you can't see.",
      hidden: 1,
    });
    await using screen = await renderSummary();
    await expect
      .element(screen.getByText("The author's overview covers items you can't see."))
      .toBeVisible();
    await expect
      .element(screen.getByRole("button", { name: "Write one from what I can see" }))
      .toBeVisible();
  });

  it("explains a summary where every item is hidden", async () => {
    resetState();
    api.view = summary({ groups: [], hidden: 3, narrative: null, narrativeWithheld: "Withheld." });
    await using screen = await renderSummary();
    await expect
      .element(screen.getByText(/You don't have access to any of the 3 items/))
      .toBeVisible();
  });

  it("folds a long group and marks a deleted pull request", async () => {
    resetState();
    const items = Array.from({ length: 59 }, (_, index) =>
      pr({ id: `r${index}`, target: `acme/claims#${index}`, title: `#${index} Change ${index}` }),
    );
    items.push(
      pr({
        id: "gone",
        title: null,
        target: "acme/claims#999",
        gone: true,
        state: "no longer exists",
      }),
    );
    api.view = summary({ groups: [{ kind: "pr", label: "Pull requests", items }] });
    await using screen = await renderSummary();
    await expect.element(screen.getByRole("button", { name: "Show 52 more" })).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "Show 52 more" }));
    await expect.element(screen.getByText("acme/claims#999")).toBeVisible();
    await expect.element(screen.getByText("No longer exists")).toBeVisible();
  });

  it("keeps the original visible while a refresh runs", async () => {
    resetState();
    let finish: (view: SummaryView) => void = () => undefined;
    api.refresh.mockImplementation(() => new Promise<SummaryView>((resolve) => (finish = resolve)));
    await using screen = await renderSummary();
    await userEvent.click(screen.getByRole("button", { name: "Refresh overview" }));
    await expect.element(screen.getByText(/Writing a new overview/)).toBeVisible();
    await expect.element(screen.getByText(/Particles drew one block/)).toBeVisible();
    const refreshed = summary({
      narrative: {
        text: "Now merged; one server still needs it.",
        writtenBy: "Ada",
        writtenAt: "2026-12-09T11:00:00Z",
        original: false,
      },
      original: summary().narrative ?? null,
    });
    api.view = refreshed;
    finish(refreshed);
    await expect.element(screen.getByText("Now merged; one server still needs it.")).toBeVisible();
    await expect.element(screen.getByText("The author's original")).toBeVisible();
  });

  it("says why refresh is off", async () => {
    resetState();
    api.view = summary({ refresh: { available: false, reason: "No Claude API key is set." } });
    await using screen = await renderSummary();
    await expect.element(screen.getByRole("button", { name: "Refresh overview" })).toBeDisabled();
    await expect.element(screen.getByText(/No Claude API key is set/)).toBeVisible();
  });

  it("confirms a copied link", async () => {
    resetState();
    using clipboard = stubClipboard();
    await using screen = await renderSummary();
    await userEvent.click(
      screen.getByRole("button", { name: "Copy the link to Border particles at chunk edges" }),
    );
    await expect.element(screen.getByText("Copied")).toBeVisible();
    expect(clipboard.writeText).toHaveBeenCalledWith(LINK);
  });

  it("offers Join task while the summary's task is active", async () => {
    resetState();
    api.view = summary({ joinTask: { taskId: "t-1", title: "Borders", project: "north" } });
    await using screen = await renderSummary();
    await expect.element(screen.getByRole("button", { name: "Join task" })).toBeVisible();
  });

  it("opens a draft that starts the session from the summary", async () => {
    resetState();
    api.projects = [
      {
        id: "p1",
        environmentId: "e1",
        title: "claims",
        workspaceRoot: "/work/claims",
        repositoryIdentity: { canonicalKey: "github.com/acme/claims" },
      },
    ];
    api.plan = { summary: "7Kq2xV", project: "north", repos: [{ name: "acme/claims" }] };
    api.handleNewThread.mockResolvedValue({ draftId: "d1", threadId: "t1" });
    await using screen = await renderSummary();
    await userEvent.click(screen.getByRole("button", { name: "Start a session" }));
    await vi.waitFor(() => expect(api.handleNewThread).toHaveBeenCalled());
    const options = api.handleNewThread.mock.calls[0]![1] as { prompt: string };
    expect(options.prompt).toContain("`fromSummary` set to `7Kq2xV`");
  });

  it("says a missing or expired summary isn't here, the same for both", async () => {
    resetState();
    api.get = async () => {
      throw new CodeitorisApiError({
        status: 404,
        code: "summary.unknown",
        detail: "No summary has this link, or it expired or was deleted.",
      });
    };
    await using screen = await renderSummary();
    await expect.element(screen.getByText("This summary isn't here")).toBeVisible();
    await expect.element(screen.getByRole("link", { name: "See all summaries" })).toBeVisible();
  });
});
