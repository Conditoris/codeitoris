import { describe, expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import "../../index.css";
import { render } from "../../../test/render";
import { ContextHeader, type HeaderPick } from "./ContextHeader";
import type { SessionRow } from "./sessionModel";

const session = { key: "env:t1", title: "Fix the login" } as SessionRow;

const header = (agent: string | null, agentPicks: ReadonlyArray<HeaderPick>) => (
  <ContextHeader
    network="Alpha"
    task={null}
    session={session}
    repo={null}
    file={null}
    networkPicks={[]}
    taskPicks={[]}
    sessionPicks={[]}
    agent={agent}
    agentPicks={agentPicks}
    filePicks={[]}
    onRevealRepo={() => undefined}
    extra={null}
  />
);

describe("context header agent", () => {
  it("leaves the agent out for a session without subagents", async () => {
    await using screen = await render(header(null, []));
    await expect
      .element(screen.getByRole("button", { name: "Session: Fix the login" }))
      .toBeVisible();
    expect(screen.container.querySelector('[aria-label^="Agent:"]')).toBeNull();
  });

  it("lists the session's subagents and opens the one picked", async () => {
    const openAgent = vi.fn();
    await using screen = await render(
      header("Search the repo", [
        { key: "env:t1", label: "Main agent", onPick: vi.fn() },
        { key: "a1", label: "Search the repo", detail: "Working, own checkout", onPick: openAgent },
      ]),
    );
    await userEvent.click(screen.getByRole("button", { name: "Agent: Search the repo" }));
    const item = screen.getByRole("menuitem", { name: /Search the repo/ });
    await expect.element(screen.getByText("Working, own checkout")).toBeVisible();
    await userEvent.click(item);
    expect(openAgent).toHaveBeenCalledOnce();
  });
});
