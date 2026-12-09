import type { CodeitorisStatus } from "@conditoris/client/localApi";
import { describe, expect, it } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import "../../index.css";
import { render } from "../../../test/render";
import { useBoardStore } from "../board/boardStore";
import { useCodeitorisStatusStore } from "../codeitorisStatusStore";
import { InboxButton } from "./InboxButton";

describe("inbox button", () => {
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
    await using _screen = await render(<InboxButton />);
    const trigger = page.getByRole("button", { name: "Inbox: 1 question waiting on you" });
    await expect.element(trigger).toBeVisible();
    await trigger.click();
    await expect.element(page.getByText("Which branch should I use?")).toBeVisible();
    await expect.element(page.getByRole("textbox", { name: "Answer Ada's agent" })).toBeVisible();
  });
});

describe("inbox button without a list", () => {
  const signIn = (reachable: boolean) =>
    useCodeitorisStatusStore.setState({
      status: {
        account: { state: "signed-in" },
        reachability: { reachable },
      } as unknown as CodeitorisStatus,
    });

  it("says it is loading before the board arrives", async () => {
    signIn(true);
    useBoardStore.setState({ board: null, loadError: null });
    await using _screen = await render(<InboxButton />);
    await page.getByRole("button", { name: "Inbox, nothing waiting" }).click();
    await expect.element(page.getByText("Loading what waits on you.")).toBeVisible();
    await expect.element(page.getByText(/Nothing right now/)).not.toBeInTheDocument();
  });

  it("says the backend is unreachable instead of claiming nothing waits", async () => {
    signIn(false);
    useBoardStore.setState({ board: null, loadError: null });
    await using _screen = await render(<InboxButton />);
    await page.getByRole("button", { name: "Inbox, nothing waiting" }).click();
    await expect.element(page.getByText(/can't reach your team's backend/)).toBeVisible();
    await expect.element(page.getByText(/Nothing right now/)).not.toBeInTheDocument();
  });

  it("marks a list that may be out of date", async () => {
    signIn(false);
    useBoardStore.setState({ board: { waiting: [], mine: [], team: [] }, loadError: null });
    await using _screen = await render(<InboxButton />);
    await page.getByRole("button", { name: "Inbox, nothing waiting" }).click();
    await expect.element(page.getByText(/may be out of date/)).toBeVisible();
  });
});
