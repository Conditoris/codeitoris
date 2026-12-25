import type { TaskRowView } from "@conditoris/client/board";
import type { CodeitorisStatus } from "@conditoris/client/localApi";
import { createMemoryHistory } from "@tanstack/react-router";
import { WS_METHODS } from "@t3tools/contracts";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import type * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import "../../index.css";
import { AppRoot } from "~/AppRoot";
// The drawer loads ChatView lazily, and its first transform takes several seconds.
import "~/components/ChatView";
import * as primaryAuth from "~/environments/primary/auth";
import { __setClientSettingsForTests } from "~/hooks/useSettings";
import { getRouter } from "~/router";

import {
  answerRpc,
  installFakeEnvironment,
  threadWithHistory,
  type FakeDriver,
} from "../../../test/fakeEnvironment";
import { render } from "../../../test/render";

const thread = threadWithHistory("thread-task-drawer", 2);

const task: TaskRowView = {
  id: "t1",
  title: "Thread Reply Test",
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

vi.mock("~/environments/primary/auth", { spy: true });
vi.mock(
  "../../../../../packages/client-runtime/src/connection/driver.ts",
  async (importOriginal) => {
    const [actual, { fakeDriver }, Layer] = await Promise.all([
      importOriginal<{ readonly ConnectionDriver: Context.Key<unknown, FakeDriver> }>(),
      import("../../../test/fakeEnvironment"),
      import("effect/Layer"),
    ]);
    return { ...actual, layer: Layer.succeed(actual.ConnectionDriver, fakeDriver) };
  },
);

vi.mock(import("../board/boardApi"), async (original) => {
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
          workingDirectory: "/workspace/render",
          thread: "thread-task-drawer",
          taskId: "t1",
        },
      ],
      task: async () => ({ task, context: {} as never }),
      renameTask: async () => undefined as never,
    },
  };
});

import { useCodeitorisStatusStore } from "../codeitorisStatusStore";

const signedIn = {
  backendUrl: "https://backend.example.com",
  account: { state: "signed-in", session: { member: { id: "m-you" } } },
  reachability: { reachable: true, checkedAt: "2026-01-01T00:00:00.000Z" },
  signIn: { phase: "idle" },
} as unknown as CodeitorisStatus;

async function openIde() {
  await page.viewport(1440, 900);
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  vi.spyOn(primaryAuth, "resolveInitialServerAuthGateState").mockResolvedValue({
    status: "authenticated",
  });
  useCodeitorisStatusStore.setState({ status: signedIn, loadError: null });
  const router = getRouter(
    createMemoryHistory({
      initialEntries: ["/ide"],
    }),
  );
  await router.load();
  return router;
}

it("opens a file linked in the chat, in the IDE's own tabs", async () => {
  const last = thread.items.at(-1)!;
  const linked = {
    ...thread,
    items: [
      ...thread.items.slice(0, -1),
      { ...last, text: "Most of the change is in [Pet.kt](src/pets/Pet.kt:12)." } as typeof last,
    ],
  };
  using _environment = installFakeEnvironment([linked]);
  using _files = answerRpc(WS_METHODS.filesystemGetMetadata, (input: { paths: string[] }) =>
    Effect.succeed({ entries: input.paths.map(() => ({ kind: "file" as const })) }),
  );
  const router = await openIde();
  await using _app = await render(<AppRoot router={router} />, { router: false });
  await page.getByText(thread.title, { exact: true }).first().click();
  const drawer = page.getByRole("region", { name: "Session drawer" });
  await drawer.getByRole("link", { name: /Pet\.kt/ }).click();
  await expect
    .element(page.getByRole("tab", { name: /Pet\.kt/ }))
    .toHaveAttribute("aria-selected", "true");
  expect(router.state.location.pathname).toBe("/ide");
});

it("shows a task thread's messages in the IDE drawer", async () => {
  using _environment = installFakeEnvironment([thread]);
  const router = await openIde();
  await using _app = await render(<AppRoot router={router} />, { router: false });

  // The app sidebar is the IDE page's sessions list, and opens the thread in place.
  await page.getByText(thread.title, { exact: true }).first().click();
  await vi.waitFor(() => expect(router.state.location.pathname).toBe("/ide"));

  const drawer = page.getByRole("region", { name: "Session drawer" });
  const scroller = () =>
    drawer.element().querySelector(".messages-timeline-scroll")!.getBoundingClientRect();
  const lastLine = drawer.getByText(/so the layout no longer jumps/).last();
  await expect.element(lastLine).toBeInTheDocument();
  // The IDE header names the task, so the short drawer keeps its room for the conversation.
  expect(drawer.getByText(/This chat is a task/).query()).toBeNull();
  await vi.waitFor(() => {
    const line = lastLine.element().getBoundingClientRect();
    expect(line.top).toBeGreaterThanOrEqual(scroller().top);
    expect(line.bottom).toBeLessThanOrEqual(scroller().bottom);
  });
});
