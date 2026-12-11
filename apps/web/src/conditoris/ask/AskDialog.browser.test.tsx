import type { AskAnswerView } from "@conditoris/client/ask";
import type { CodeitorisStatus } from "@conditoris/client/localApi";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "../../index.css";
import { render } from "../../../test/render";

const state = vi.hoisted(() => ({
  ask: vi.fn<(request: unknown) => Promise<AskAnswerView>>(),
  handleNewThread: vi.fn<(ref: unknown, options: unknown) => Promise<unknown>>(),
}));

vi.mock(import("./askApi"), () => ({ askApi: { ask: (request) => state.ask(request) } }));
vi.mock(import("../memberAccess"), async (original) => ({
  ...(await original()),
  loadCatalogProjects: async () => [
    { slug: "north", displayName: "North", repos: [{ name: "acme/survival" }] },
  ],
}));
vi.mock(import("~/state/entities"), async (original) => ({
  ...(await original()),
  useProjects: () =>
    [
      {
        id: "p1",
        environmentId: "e1",
        title: "survival",
        repositoryIdentity: { canonicalKey: "github.com/acme/survival" },
      },
    ] as never,
}));
vi.mock(import("~/hooks/useHandleNewThread"), async (original) => ({
  ...(await original()),
  useHandleNewThread: () =>
    ({
      activeThread: null,
      activeDraftThread: null,
      handleNewThread: (ref: unknown, options: unknown) => state.handleNewThread(ref, options),
    }) as never,
}));

vi.mock(import("../inbox/InboxButton"), () => ({
  InboxButton: () => <button type="button">Inbox</button>,
}));

import { CodeitorisApiError } from "../codeitorisApi";
import { useCodeitorisStatusStore } from "../codeitorisStatusStore";
import { HeaderActions } from "../HeaderActions";
import { AskDialog } from "./AskDialog";
import { useAskStore } from "./askStore";

const signedIn: CodeitorisStatus = {
  backendUrl: "https://backend.example.com",
  account: { state: "signed-in", session: null },
  reachability: { reachable: true, checkedAt: "2026-01-01T00:00:00.000Z" },
  signIn: { phase: "idle" },
};

const answer: AskAnswerView = {
  question: "Which version of survival is live?",
  answer:
    "survival runs **a91c4e2**. See [the notes](https://example.com/notes) <img src=x onerror=alert(1)> and [bad](javascript:alert(1)).",
  sources: [
    { kind: "learning", id: "l1", label: "Shop refunds go through EconomyTransaction" },
    { kind: "state", id: "state", label: "North state", builtAt: "2026-12-09T10:42:00Z" },
    { kind: "skill", id: "s1", label: "folia-port" },
    { kind: "runbook", id: "r1", label: "Restart runbook" },
  ],
  project: "north",
  followUp: { project: "north", prompt: "Follow up on survival." },
};

function resetAsk() {
  state.ask.mockReset();
  useCodeitorisStatusStore.setState({ status: signedIn, loadError: null });
  useAskStore.setState({ dialogOpen: false });
  useAskStore.getState().setQuestion("");
}

async function openAndAsk(question = "Which version of survival is live?") {
  const screen = await render(<AskDialog />);
  await userEvent.keyboard("{Control>}/{/Control}");
  await userEvent.fill(page.getByRole("textbox", { name: "Question" }), question);
  await userEvent.click(page.getByRole("button", { name: "Ask", exact: true }));
  return screen;
}

describe("AskDialog", () => {
  it("opens a learning source on the Learnings page", async () => {
    resetAsk();
    state.ask.mockResolvedValue(answer);
    await using screen = await openAndAsk();
    expect(state.ask).toHaveBeenCalledWith({ question: "Which version of survival is live?" });
    await expect.element(page.getByText("a91c4e2", { exact: true })).toBeVisible();
    await expect
      .element(page.getByRole("link", { name: "the notes" }))
      .toHaveAttribute("href", "https://example.com/notes");
    expect(page.getByRole("link", { name: "bad" }).query()?.getAttribute("href") ?? "").not.toMatch(
      /javascript/,
    );
    expect(document.querySelector("[role=dialog] [onerror]")).toBeNull();
    await expect.element(page.getByText(/^North state, built/)).toBeVisible();
    await userEvent.click(page.getByRole("button", { name: /Shop refunds/ }));
    expect(screen.router?.state.location.search).toEqual({ learning: "l1" });
  });

  it("opens a skill source on the Skills page and shows an unknown kind as text", async () => {
    resetAsk();
    state.ask.mockResolvedValue(answer);
    await using screen = await openAndAsk();
    await expect.element(page.getByText("Restart runbook")).toBeVisible();
    expect(page.getByRole("button", { name: "Restart runbook" }).query()).toBeNull();
    await userEvent.click(page.getByRole("button", { name: "folia-port" }));
    expect(screen.router?.state.location.pathname).toBe("/skills");
    expect(screen.router?.state.location.search).toEqual({ skill: "s1" });
  });

  it("starts a chat with the follow-up prompt in a local project of the answer's project", async () => {
    resetAsk();
    state.ask.mockResolvedValue(answer);
    state.handleNewThread.mockResolvedValue(null);
    await using _screen = await openAndAsk();
    await userEvent.click(page.getByRole("button", { name: "Continue in a new chat" }));
    expect(state.handleNewThread).toHaveBeenCalledWith(
      { environmentId: "e1", projectId: "p1" },
      { prompt: "Follow up on survival." },
    );
    await expect.element(page.getByText("Codeitoris could not open a new chat.")).toBeVisible();
  });

  it("says the ask bar is off without offering a retry", async () => {
    resetAsk();
    state.ask.mockRejectedValue(
      new CodeitorisApiError({ status: 503, code: "ask.off", detail: "Off." }),
    );
    await using _screen = await openAndAsk();
    await expect.element(page.getByText("The ask bar is off")).toBeVisible();
    expect(page.getByRole("button", { name: "Try again" }).query()).toBeNull();
  });
});

const questionField = () => page.getByRole("textbox", { name: "Question" });
const popover = () => page.getByRole("dialog", { name: "Ask about your projects" });

const header = (width: number) => (
  <>
    <header className="drag-region flex items-center gap-3" style={{ width }}>
      <h1 className="min-w-0 truncate">Tickets</h1>
      <HeaderActions />
    </header>
    <AskDialog />
  </>
);

describe("the ask field in a header", () => {
  it("asks on Enter and keeps the question and answer through Escape", async () => {
    resetAsk();
    state.ask.mockResolvedValue(answer);
    await using _screen = await render(header(900));
    await userEvent.click(questionField());
    await userEvent.keyboard("Which version is live?");
    await expect.element(popover()).toBeVisible();
    await expect.element(questionField()).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await expect.element(page.getByText("a91c4e2", { exact: true })).toBeVisible();
    expect(state.ask).toHaveBeenCalledWith({ question: "Which version is live?" });
    expect(popover().element().querySelector("[onerror]")).toBeNull();

    await userEvent.keyboard("{Escape}");
    await expect.element(popover()).not.toBeInTheDocument();
    await expect.element(questionField()).toHaveFocus();
    await expect.element(questionField()).toHaveValue("Which version is live?");

    await userEvent.click(questionField());
    await expect.element(page.getByText("a91c4e2", { exact: true })).toBeVisible();
    const closed = vi.fn();
    const closing = new MutationObserver(closed);
    closing.observe(popover().element(), { attributeFilter: ["data-closed"] });
    await userEvent.click(questionField());
    closing.disconnect();
    expect(closed).not.toHaveBeenCalled();
    await userEvent.click(page.getByRole("button", { name: "Clear question" }));
    await expect.element(page.getByText("a91c4e2", { exact: true })).not.toBeInTheDocument();
    await expect.element(questionField()).toHaveValue("");
    expect(state.ask).toHaveBeenCalledTimes(1);
  });

  it("takes the caret on the shortcut, and opens the dialog where the field doesn't fit", async () => {
    resetAsk();
    await using screen = await render(header(900));
    await expect.element(questionField()).toBeVisible();
    await userEvent.keyboard("{Control>}/{/Control}");
    await expect.element(questionField()).toHaveFocus();
    await expect.element(popover()).toBeVisible();
    expect(useAskStore.getState().dialogOpen).toBe(false);
    await userEvent.keyboard("Who owns the shop?");

    await screen.rerender(header(360));
    await expect.element(questionField()).not.toBeInTheDocument();
    await expect.element(page.getByRole("button", { name: "Ask", exact: true })).toBeVisible();
    await userEvent.keyboard("{Control>}/{/Control}");
    await expect.element(questionField()).toHaveValue("Who owns the shop?");
    expect(useAskStore.getState().dialogOpen).toBe(true);
  });

  it("reaches the popover with Tab and comes back with Shift+Tab", async () => {
    resetAsk();
    await using _screen = await render(header(900));
    await userEvent.click(questionField());
    await userEvent.keyboard("Who?{Tab}");
    await expect.element(page.getByRole("combobox", { name: "Project" })).toHaveFocus();
    await userEvent.keyboard("{Shift>}{Tab}{/Shift}");
    await expect.element(questionField()).toHaveFocus();
    await expect.element(popover()).toBeVisible();
    await userEvent.keyboard("{Shift>}{Tab}{/Shift}");
    await expect.element(page.getByRole("button", { name: "Inbox" })).toHaveFocus();
    await expect.element(popover()).not.toBeInTheDocument();
  });

  it("asks about the picked project", async () => {
    resetAsk();
    state.ask.mockResolvedValue(answer);
    await using _screen = await render(header(900));
    await userEvent.click(questionField());
    await userEvent.keyboard("Who?");
    await userEvent.click(page.getByRole("combobox", { name: "Project" }));
    await userEvent.click(page.getByRole("option", { name: "North" }));
    await expect.element(popover()).toBeVisible();
    await userEvent.click(page.getByRole("button", { name: "Ask", exact: true }));
    await vi.waitFor(() =>
      expect(state.ask).toHaveBeenCalledWith({ question: "Who?", project: "north" }),
    );
  });

  it("ignores an answer to a question that has since changed", async () => {
    resetAsk();
    const first = Promise.withResolvers<AskAnswerView>();
    state.ask.mockReturnValueOnce(first.promise).mockResolvedValueOnce({
      ...answer,
      answer: "The second answer.",
    });
    await using _screen = await render(header(900));
    await userEvent.click(questionField());
    await userEvent.keyboard("First{Enter}");
    await expect.element(page.getByText("Looking it up")).toBeVisible();
    await userEvent.keyboard(" and second{Enter}");
    await expect.element(page.getByText("The second answer.")).toBeVisible();
    first.resolve(answer);
    await first.promise;
    await expect.element(page.getByText("The second answer.")).toBeVisible();
    expect(page.getByText("a91c4e2", { exact: true }).query()).toBeNull();
  });

  it("shows no field when signed out, and forgets the last member's answer", async () => {
    resetAsk();
    state.ask.mockResolvedValue(answer);
    await using _screen = await render(header(900));
    await userEvent.click(questionField());
    await userEvent.keyboard("Who?{Enter}");
    await expect.element(page.getByText("a91c4e2", { exact: true })).toBeVisible();
    useCodeitorisStatusStore.setState({
      status: { ...signedIn, account: { state: "signed-out", endedReason: null } },
    });
    await expect.element(questionField()).not.toBeInTheDocument();
    expect(useAskStore.getState()).toMatchObject({ question: "", result: { kind: "idle" } });
    await userEvent.keyboard("{Control>}/{/Control}");
    await expect.element(page.getByText("Sign in to ask")).toBeVisible();
  });
});
