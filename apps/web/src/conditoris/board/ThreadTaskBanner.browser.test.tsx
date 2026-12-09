import type { TaskRowView } from "@conditoris/client/board";
import type { CodeitorisStatus } from "@conditoris/client/localApi";
import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { describe, expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import "../../index.css";
import { render } from "../../../test/render";

const state = vi.hoisted(() => ({
  rename: vi.fn<(taskId: string, title: string) => Promise<never>>(),
}));

vi.mock(import("~/state/entities"), async (original) => ({
  ...(await original()),
  useThreadShell: (() => ({
    projectId: "p1",
    worktreePath: "D:/work",
    title: "Test Reply Check",
    titleRegeneration: null,
  })) as never,
  useProject: (() => null) as never,
}));

vi.mock(import("./boardApi"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    boardApi: {
      ...actual.boardApi,
      sessions: async () => [
        {
          id: "s1",
          memberId: "m-you",
          memberName: "Ada",
          device: "desktop",
          status: "working",
          lastSeenAt: "2026-12-09T10:00:00Z",
          mine: true,
          workingDirectory: "D:/work",
          thread: "thread-1",
          taskId: "t1",
        },
      ],
      task: async () => ({ task, context: {} as never }),
      renameTask: (taskId: string, title: string) => state.rename(taskId, title),
    },
  };
});

import { useCodeitorisStatusStore } from "../codeitorisStatusStore";
import { ThreadTaskBanner } from "./ThreadTaskBanner";

const task: TaskRowView = {
  id: "t1",
  title: "Untitled task",
  project: "acme",
  network: "Acme",
  status: "active",
  owner: { id: "m-you", name: "Ada" },
  members: [{ id: "m-you", name: "Ada" }],
  sessionCount: 1,
  sessions: [],
  branches: [],
  tickets: [],
  createdAt: "2026-12-09T09:00:00Z",
  lastActivityAt: "2026-12-09T10:00:00Z",
  mine: true,
  canJoin: false,
};

const signedIn = {
  backendUrl: "https://backend.example.com",
  account: { state: "signed-in", session: { member: { id: "m-you" } } },
  reachability: { reachable: true, checkedAt: "2026-01-01T00:00:00.000Z" },
  signIn: { phase: "idle" },
} as unknown as CodeitorisStatus;

describe("ThreadTaskBanner", () => {
  it("takes its own space above the first message and names the task after the chat", async () => {
    state.rename.mockResolvedValue(undefined as never);
    useCodeitorisStatusStore.setState({ status: signedIn, loadError: null });
    await using _screen = await render(
      <div className="flex h-96 flex-col">
        <ThreadTaskBanner
          environmentId={EnvironmentId.make("env-1")}
          threadId={ThreadId.make("thread-1")}
        />
        <p>First message</p>
      </div>,
      { router: "/" },
    );

    await expect.element(page.getByText(/This chat is a task/)).toBeVisible();
    const banner = page.getByRole("status").element().getBoundingClientRect();
    const message = page.getByText("First message").element().getBoundingClientRect();
    expect(message.top).toBeGreaterThanOrEqual(banner.bottom);
    expect(state.rename).toHaveBeenCalledWith("t1", "Test Reply Check");
  });
});
