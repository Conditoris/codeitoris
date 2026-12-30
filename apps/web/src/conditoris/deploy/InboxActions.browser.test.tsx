import type { CodeitorisStatus } from "@conditoris/client/localApi";
import { describe, expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import "../../index.css";
import { render } from "../../../test/render";

vi.mock(import("./pendingActionsStore"), async (original) => ({
  ...(await original()),
  usePendingActionsPolling: () => undefined,
}));

import { useBoardStore } from "../board/boardStore";
import { useCodeitorisStatusStore } from "../codeitorisStatusStore";
import { useMyLeasesStore } from "../devservers/myLeasesStore";
import { SidebarProvider } from "~/components/ui/sidebar";
import { InboxNavItem } from "../inbox/InboxNavItem";
import { createStubDeployApi } from "./deployStub";
import { usePendingActionsStore } from "./pendingActionsStore";

const inbox = (
  <SidebarProvider>
    <InboxNavItem />
  </SidebarProvider>
);

function signIn(reachable: boolean) {
  useCodeitorisStatusStore.setState({
    status: {
      account: { state: "signed-in", session: { member: { id: "m-other" } } },
      reachability: { reachable },
    } as unknown as CodeitorisStatus,
  });
  useBoardStore.setState({ board: { waiting: [], mine: [], team: [] }, loadError: null });
  useMyLeasesStore.setState({ mine: null });
}

describe("actions to confirm in the inbox", () => {
  it("names them in the banner and lists each with a link to its confirm screen", async () => {
    signIn(true);
    usePendingActionsStore.setState({
      deployer: true,
      actions: await createStubDeployApi().actions(),
      loadError: null,
    });
    await using _screen = await render(inbox);
    await page.getByRole("button", { name: "Inbox: 7 actions to confirm waiting on you" }).click();
    const list = page.getByRole("region", { name: "Actions to confirm" });
    await expect
      .element(list.getByRole("link", { name: /Hot patch 2 PRs to production/ }))
      .toHaveAttribute("href", "/deploy/actions/act-hotpatch");
  });

  it("keeps the last list and says it may be out of date when a reload fails", async () => {
    signIn(false);
    usePendingActionsStore.setState({
      deployer: true,
      actions: await createStubDeployApi().actions(),
      loadError: "offline",
    });
    await using _screen = await render(inbox);
    await page.getByRole("button", { name: /^Inbox: 7 actions to confirm/ }).click();
    await expect.element(page.getByText(/This list may be out of date/)).toBeVisible();
  });

  it("says nothing waits when there is nothing", async () => {
    signIn(true);
    usePendingActionsStore.setState({ deployer: true, actions: [], loadError: null });
    await using _screen = await render(inbox);
    await page.getByRole("button", { name: "Inbox, nothing waiting" }).click();
    await expect.element(page.getByText(/actions to confirm land here/)).toBeVisible();
  });

  it("says the backend is unreachable instead of claiming nothing waits", async () => {
    signIn(false);
    usePendingActionsStore.setState({ deployer: true, actions: null, loadError: "offline" });
    await using _screen = await render(inbox);
    await page.getByRole("button", { name: "Inbox, nothing waiting" }).click();
    await expect
      .element(page.getByText(/Actions to confirm show here once it's back/))
      .toBeVisible();
  });

  it("stays out of the inbox for members without deploy", async () => {
    signIn(true);
    usePendingActionsStore.setState({ deployer: false, actions: null, loadError: null });
    await using _screen = await render(inbox);
    await page.getByRole("button", { name: "Inbox, nothing waiting" }).click();
    await expect.element(page.getByText(/To confirm/)).not.toBeInTheDocument();
  });
});
