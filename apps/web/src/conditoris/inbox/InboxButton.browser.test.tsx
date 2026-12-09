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
