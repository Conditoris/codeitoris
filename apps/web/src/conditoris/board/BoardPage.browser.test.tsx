import type { BoardView, TaskRowView } from "@conditoris/client/board";
import type { CodeitorisStatus } from "@conditoris/client/localApi";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "../../index.css";
import { render } from "../../../test/render";

const task: TaskRowView = {
  id: "t1",
  title: "Fix the border particles",
  project: "acme",
  network: "Acme",
  status: "active",
  owner: { id: "m1", name: "Ada" },
  members: [{ id: "m1", name: "Ada" }],
  sessionCount: 1,
  sessions: [],
  branches: [],
  tickets: [],
  createdAt: "2026-12-09T09:00:00Z",
  lastActivityAt: "2026-12-09T10:00:00Z",
  mine: true,
  canJoin: false,
};

vi.mock(import("~/components/ui/sidebar"), async (original) => ({
  ...(await original()),
  SidebarInset: (({ children }: { children: ReactNode }) => <main>{children}</main>) as never,
}));
vi.mock(import("./boardApi"), () => ({
  boardApi: {
    sessions: async () => [],
    messages: async () => [],
    task: async () => ({
      task,
      context: {
        decisions: [],
        done: [],
        openQuestions: [],
        notes: [],
        handoffs: [],
        touching: [],
      },
    }),
  } as never,
}));

import { useCodeitorisStatusStore } from "../codeitorisStatusStore";
import { BoardPage } from "./BoardPage";
import { useBoardStore } from "./boardStore";

const signedIn: CodeitorisStatus = {
  backendUrl: "https://backend.example.com",
  account: { state: "signed-in", session: null },
  reachability: { reachable: true, checkedAt: "2026-01-01T00:00:00.000Z" },
  signIn: { phase: "idle" },
};

async function renderPage(path: string) {
  await page.viewport(1280, 800);
  useCodeitorisStatusStore.setState({ status: signedIn, loadError: null });
  useBoardStore.setState({
    board: { waiting: [], mine: [task], team: [] } as unknown as BoardView,
  });
  return render(<BoardPage />, { router: path });
}

describe("Team page, Tasks tab", () => {
  it("gives the tasks the whole width until one is picked, and links the summaries", async () => {
    await using screen = await renderPage("/board");
    await expect.element(screen.getByText("Fix the border particles")).toBeVisible();
    expect(screen.getByRole("complementary", { name: "Selected task" }).query()).toBeNull();
    await expect
      .element(screen.getByRole("link", { name: "Summaries" }))
      .toHaveAttribute("href", "/summaries");
  });

  it("shows the task a link names, and closes it", async () => {
    await using screen = await renderPage("/board?task=t1");
    const panel = screen.getByRole("complementary", { name: "Selected task" });
    await expect
      .element(panel.getByRole("heading", { name: "Fix the border particles" }))
      .toBeVisible();
    await userEvent.click(panel.getByRole("button", { name: "Close" }));
    await vi.waitFor(() => expect(panel.query()).toBeNull());
  });
});
