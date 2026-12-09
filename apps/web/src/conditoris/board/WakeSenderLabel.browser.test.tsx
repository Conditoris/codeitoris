import { WAKE_MESSAGE_PREFIX, wakePrompt } from "@conditoris/client/board";
import { describe, expect, it } from "vite-plus/test";

import { render } from "../../../test/render";
import { WakeSenderLabel } from "./WakeSenderLabel";

describe("wake sender label", () => {
  it("names the teammate whose agent's message started the turn", async () => {
    await using screen = await render(
      <WakeSenderLabel message={{ id: `${WAKE_MESSAGE_PREFIX}m1`, text: wakePrompt("Bo Lind") }} />,
    );
    await expect.element(screen.getByText("From Bo Lind's agent")).toBeVisible();
  });

  it("shows a quoted name as plain text", async () => {
    await using screen = await render(
      <WakeSenderLabel message={{ id: `${WAKE_MESSAGE_PREFIX}m2`, text: wakePrompt('Ro"sa') }} />,
    );
    await expect.element(screen.getByText(`From Ro"sa's agent`)).toBeVisible();
  });

  it("says nothing on the person's own messages", async () => {
    await using screen = await render(
      <WakeSenderLabel message={{ id: "m3", text: wakePrompt("Bo") }} />,
    );
    expect(screen.container.textContent).toBe("");
  });
});
