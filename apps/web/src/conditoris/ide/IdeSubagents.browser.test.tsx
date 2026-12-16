import type { CodeitorisStatus } from "@conditoris/client/localApi";
import { createMemoryHistory } from "@tanstack/react-router";
import { RunId, TurnItemId, type OrchestrationV2TurnItem, type ThreadId } from "@t3tools/contracts";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import * as DateTime from "effect/DateTime";
import type * as Context from "effect/Context";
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
  installFakeEnvironment,
  threadWithHistory,
  type FakeDriver,
} from "../../../test/fakeEnvironment";
import { render } from "../../../test/render";

const parent = threadWithHistory("ide-parent", 1);
const subagent = {
  ...threadWithHistory("ide-subagent", 1),
  title: "Search the repo",
  providerSubagentOf: parent.id,
};

// A tool call made just now unless `minutesAgo` says otherwise.
function toolItem(
  threadId: ThreadId,
  id: string,
  fields:
    | { readonly type: "command_execution"; readonly input: string }
    | { readonly type: "file_change"; readonly fileName: string },
  status: "running" | "completed",
  minutesAgo = 0,
): OrchestrationV2TurnItem {
  const now = DateTime.subtract(DateTime.nowUnsafe(), { minutes: minutesAgo });
  return {
    id: TurnItemId.make(id),
    threadId,
    runId: RunId.make(`${threadId}-run-0`),
    nodeId: null,
    providerThreadId: null,
    providerTurnId: null,
    nativeItemRef: null,
    parentItemId: null,
    ordinal: 10,
    status,
    title: null,
    startedAt: now,
    completedAt: status === "running" ? null : now,
    updatedAt: now,
    ...fields,
  };
}

function treeRow(path: string): HTMLElement | null {
  for (const host of document.querySelectorAll("*")) {
    const row = host.shadowRoot?.querySelector<HTMLElement>(`[data-item-path="${path}"]`);
    if (row) return row;
  }
  return null;
}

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

const backend = vi.hoisted(() => ({ sessions: async (): Promise<never[]> => [] }));
vi.mock(import("../board/boardApi"), async (original) => {
  const actual = await original();
  return { ...actual, boardApi: { ...actual.boardApi, sessions: () => backend.sessions() } };
});

import { useCodeitorisStatusStore } from "../codeitorisStatusStore";

const signedIn = {
  backendUrl: "https://backend.example.com",
  account: { state: "signed-in", session: { member: { id: "m-you" } } },
  reachability: { reachable: true, checkedAt: "2026-01-01T00:00:00.000Z" },
  signIn: { phase: "idle" },
} as unknown as CodeitorisStatus;

async function openIde(threads: Parameters<typeof installFakeEnvironment>[0]) {
  const environment = installFakeEnvironment(threads);
  await page.viewport(1440, 900);
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const auth = vi
    .spyOn(primaryAuth, "resolveInitialServerAuthGateState")
    .mockResolvedValue({ status: "authenticated" });
  useCodeitorisStatusStore.setState({ status: signedIn, loadError: null });
  const router = getRouter(createMemoryHistory({ initialEntries: ["/ide"] }));
  await router.load();
  const app = await render(<AppRoot router={router} />, { router: false });
  return {
    router,
    async [Symbol.asyncDispose]() {
      await app[Symbol.asyncDispose]();
      auth.mockRestore();
      environment[Symbol.dispose]();
    },
  };
}

it("says why tasks are missing when the backend cannot list sessions", async () => {
  backend.sessions = async () => {
    throw new Error("The backend is down.");
  };
  try {
    await using _ide = await openIde([parent]);
    await expect
      .element(page.getByRole("status").getByText("Tasks are missing: The backend is down."))
      .toBeVisible();
  } finally {
    backend.sessions = async () => [];
  }
});

it("opens a session's subagent in the IDE from the header's agent picker", async () => {
  await using ide = await openIde([parent, subagent]);
  const { router } = ide;

  await page.getByText(parent.title, { exact: true }).first().click();
  await page.getByRole("button", { name: "Agent: Main agent" }).click();
  await page.getByRole("menuitem", { name: /Search the repo/ }).click();

  await vi.waitFor(() =>
    expect(router.state.location.search).toMatchObject({ thread: subagent.id }),
  );
  await expect
    .element(page.getByRole("button", { name: `Session: ${parent.title}` }))
    .toBeVisible();
  await expect.element(page.getByRole("button", { name: "Agent: Search the repo" })).toBeVisible();
  const drawer = page.getByRole("region", { name: "Session drawer" });
  await expect.element(drawer.getByText(/Answer 0 for ide-subagent/).last()).toBeInTheDocument();
});

it("lists a finished subagent the shell leaves out, and switches agents from the list", async () => {
  const finished = { ...subagent, olderSettled: true as const };
  await using ide = await openIde([parent, finished]);
  const { router } = ide;

  await page.getByText(parent.title, { exact: true }).first().click();
  const agents = page.getByRole("region", { name: "Agents" });
  await agents.getByRole("button", { name: /Search the repo/ }).click();

  await vi.waitFor(() =>
    expect(router.state.location.search).toMatchObject({ thread: finished.id }),
  );
  const drawer = page.getByRole("region", { name: "Session drawer" });
  await expect.element(drawer.getByText(/Answer 0 for ide-subagent/).last()).toBeInTheDocument();
  await expect
    .element(agents.getByRole("button", { name: /Search the repo/ }))
    .toHaveAttribute("aria-current", "true");

  await agents.getByRole("button", { name: /Main agent/ }).click();
  await vi.waitFor(() => expect(router.state.location.search).toMatchObject({ thread: parent.id }));
  await expect.element(drawer.getByText(/Answer 0 for ide-parent/).last()).toBeInTheDocument();
});

it("shows in Live mode what the shown agent and its subagents are doing", async () => {
  const working = {
    ...parent,
    items: [
      ...parent.items,
      toolItem(
        parent.id,
        "parent-test",
        { type: "command_execution", input: "bun test" },
        "completed",
      ),
    ],
  };
  const editing = {
    ...subagent,
    items: [
      ...subagent.items,
      toolItem(
        subagent.id,
        "subagent-old-edit",
        { type: "file_change", fileName: "/workspace/render/src/session.ts" },
        "completed",
        90,
      ),
      toolItem(
        subagent.id,
        "subagent-edit",
        { type: "file_change", fileName: "/workspace/render/src/login.ts" },
        "running",
      ),
    ],
  };
  await using ide = await openIde([working, editing]);
  const { router } = ide;

  await page.getByText(parent.title, { exact: true }).first().click();
  await page.getByRole("button", { name: "Live", exact: true }).click();

  const activity = page.getByRole("region", { name: "Agent activity" });
  await expect.element(activity.getByText("Ran bun test")).toBeVisible();
  await expect.element(activity.getByText("Editing src/login.ts")).toBeVisible();
  // A subagent's edit from long ago stays in the tree.
  await vi.waitFor(() => expect(treeRow("src/session.ts")).not.toBeNull());

  await activity.getByRole("button", { name: /Search the repo/ }).click();
  await vi.waitFor(() =>
    expect(router.state.location.search).toMatchObject({ thread: subagent.id }),
  );
  await expect.element(page.getByRole("tab", { name: /login\.ts/ })).toBeInTheDocument();
  // Scoped to the shown subagent: its parent drops out of the activity list.
  await expect.element(activity.getByText("Editing src/login.ts")).toBeVisible();
  await expect.element(activity.getByText("Ran bun test")).not.toBeInTheDocument();
});

it("offers the chat view for a session it cannot open", async () => {
  await using ide = await openIde([parent]);
  const { router } = ide;
  await router.navigate({ to: "/ide", search: { env: "environment-render", thread: "gone" } });

  await expect.element(page.getByText("This session can't open here")).toBeVisible();
  await page.getByRole("button", { name: "Open in the chat view" }).click();
  await vi.waitFor(() => expect(router.state.location.pathname).toBe("/environment-render/gone"));
});
