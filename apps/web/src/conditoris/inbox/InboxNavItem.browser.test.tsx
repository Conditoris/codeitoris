import type { CodeitorisStatus } from "@conditoris/client/localApi";
import { describe, expect, it } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import "../../index.css";
import { render } from "../../../test/render";
import { useBoardStore } from "../board/boardStore";
import { useCodeitorisStatusStore } from "../codeitorisStatusStore";
import { useMyLeasesStore } from "../devservers/myLeasesStore";
import { SidebarProvider } from "~/components/ui/sidebar";
import { InboxNavItem } from "./InboxNavItem";

const inbox = (
  <SidebarProvider>
    <InboxNavItem />
  </SidebarProvider>
);

describe("inbox entry", () => {
  it("names what waits and lists it", async () => {
    useCodeitorisStatusStore.setState({
      status: { account: { state: "signed-in" } } as unknown as CodeitorisStatus,
    });
    useBoardStore.setState({
      board: {
        waiting: [
          {
            kind: "question",
            id: "q1",
            taskId: "k1",
            taskTitle: "Fix login",
            from: "Ada",
            text: "Which branch should I use?",
          },
        ],
        mine: [],
        team: [],
      },
    });
    await using _screen = await render(inbox);
    const trigger = page.getByRole("button", { name: "Inbox: 1 question waiting on you" });
    await expect.element(trigger).toHaveTextContent("Inbox1");
    await trigger.click();
    await expect.element(page.getByText("Which branch should I use?")).toBeVisible();
    await expect.element(page.getByRole("textbox", { name: "Answer Ada's agent" })).toBeVisible();
  });
});

describe("inbox button with a lease near its cap", () => {
  it("asks for the extension and names who waits", async () => {
    useCodeitorisStatusStore.setState({
      status: { account: { state: "signed-in" } } as unknown as CodeitorisStatus,
    });
    useBoardStore.setState({ board: { waiting: [], mine: [], team: [] }, loadError: null });
    useMyLeasesStore.setState({
      mine: {
        leases: [
          {
            id: "l1",
            server: "dev-3",
            holder: "Ada",
            purpose: "border particles",
            startedAt: "2026-12-09T08:00:00Z",
            expiresAt: "2026-12-09T10:20:00Z",
            capAt: "2026-12-09T10:00:00Z",
            needsExtension: true,
            waiting: ["Jun"],
          },
        ],
        queued: [],
      },
    });
    await using _screen = await render(inbox);
    await page.getByRole("button", { name: "Inbox: 1 lease extension waiting on you" }).click();
    await expect
      .element(page.getByText(/Your lease on dev-3 reaches its 2-hour cap/))
      .toBeVisible();
    await expect.element(page.getByText(/Jun is waiting for it/)).toBeVisible();
    await expect.element(page.getByRole("button", { name: "Extend 2 hours" })).toBeVisible();
    await expect.element(page.getByText(/Nothing right now/)).not.toBeInTheDocument();
  });
});

describe("inbox button without a list", () => {
  const signIn = (reachable: boolean) => {
    useMyLeasesStore.setState({ mine: null });
    useCodeitorisStatusStore.setState({
      status: {
        account: { state: "signed-in" },
        reachability: { reachable },
      } as unknown as CodeitorisStatus,
    });
  };

  it("says it is loading before the board arrives", async () => {
    signIn(true);
    useBoardStore.setState({ board: null, loadError: null });
    await using _screen = await render(inbox);
    await page.getByRole("button", { name: "Inbox, nothing waiting" }).click();
    await expect.element(page.getByText("Loading what waits on you.")).toBeVisible();
    await expect.element(page.getByText(/Nothing right now/)).not.toBeInTheDocument();
  });

  it("says the backend is unreachable instead of claiming nothing waits", async () => {
    signIn(false);
    useBoardStore.setState({ board: null, loadError: null });
    await using _screen = await render(inbox);
    await page.getByRole("button", { name: "Inbox, nothing waiting" }).click();
    await expect.element(page.getByText(/can't reach your team's backend/)).toBeVisible();
    await expect.element(page.getByText(/Nothing right now/)).not.toBeInTheDocument();
  });

  it("marks a list that may be out of date", async () => {
    signIn(false);
    useBoardStore.setState({ board: { waiting: [], mine: [], team: [] }, loadError: null });
    await using _screen = await render(inbox);
    await page.getByRole("button", { name: "Inbox, nothing waiting" }).click();
    await expect.element(page.getByText(/may be out of date/)).toBeVisible();
  });
});
