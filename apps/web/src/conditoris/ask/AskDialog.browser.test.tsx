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

vi.mock(import("./useCodeSearch"), () => ({ useCodeSearch: () => undefined }));

import { CodeitorisApiError } from "../codeitorisApi";
import { useCodeitorisStatusStore } from "../codeitorisStatusStore";
import { HeaderActions } from "../HeaderActions";
import { AskDialog } from "./AskDialog";
import { type CodeSearchRun, registerCodeSearch, useAskStore } from "./askStore";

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

  it("looks in the code when the notes don't have it, and in the project the person picks", async () => {
    resetAsk();
    state.ask.mockResolvedValue({ ...answer, answered: false });
    const search = vi.fn<CodeSearchRun>(async (_question, project, report) =>
      report(
        project === null
          ? { kind: "pick-project", projects: [{ slug: "north", displayName: "North" }] }
          : { kind: "failed", message: "North isn't set up on this machine." },
      ),
    );
    const unregister = registerCodeSearch(search);
    try {
      await using _screen = await openAndAsk("Where are borders drawn?");
      await userEvent.click(page.getByRole("button", { name: "North", exact: true }));
      await expect.element(page.getByText("North isn't set up on this machine.")).toBeVisible();
      expect(search.mock.calls.map(([question, project]) => [question, project])).toEqual([
        ["Where are borders drawn?", null],
        ["Where are borders drawn?", "north"],
      ]);
      expect(state.ask).toHaveBeenCalledTimes(1);
      await userEvent.click(page.getByRole("button", { name: "Try again" }));
      expect(search).toHaveBeenCalledTimes(3);
    } finally {
      unregister();
    }
  });

  it("looks in the code while the backend can't answer, but never with a secret", async () => {
    resetAsk();
    const search = vi.fn<CodeSearchRun>(async () => undefined);
    const unregister = registerCodeSearch(search);
    try {
      state.ask.mockRejectedValueOnce(
        new CodeitorisApiError({ status: 503, code: "ask.off", detail: "Off." }),
      );
      await using _screen = await openAndAsk();
      await vi.waitFor(() => expect(search).toHaveBeenCalledOnce());
      state.ask.mockRejectedValueOnce(
        new CodeitorisApiError({ status: 400, code: "ask.secret", detail: "Secret." }),
      );
      await userEvent.fill(page.getByRole("textbox", { name: "Question" }), "Is abc valid?");
      await userEvent.click(page.getByRole("button", { name: "Ask", exact: true }));
      await expect.element(page.getByText(/looks like it holds a secret/)).toBeVisible();
      expect(search).toHaveBeenCalledOnce();
    } finally {
      unregister();
    }
  });
});

const questionField = () => page.getByRole("textbox", { name: "Question" });
const popover = () => page.getByRole("dialog", { name: "Ask about your projects" });

const header = (width: number) => (
  <>
    <header className="drag-region flex items-center gap-3" style={{ width }}>
      <HeaderActions>
        <h1 className="min-w-0 truncate">Tickets</h1>
        <button type="button">New ticket</button>
      </HeaderActions>
    </header>
    <AskDialog />
  </>
);

describe("the ask field in a header", () => {
  it("sits in the middle, whatever the page puts beside it", async () => {
    resetAsk();
    await using screen = await render(header(900));
    await expect.element(questionField()).toBeVisible();
    const middle = (element: Element) => {
      const box = element.getBoundingClientRect();
      return box.left + box.width / 2;
    };
    const field = questionField().element().closest("form")!;
    const bar = screen.container.querySelector("header")!;
    expect(Math.abs(middle(field) - middle(bar))).toBeLessThan(2);
  });

  it("gives way to a page's own controls instead of covering them", async () => {
    resetAsk();
    await using _screen = await render(
      <header className="flex items-center gap-3" style={{ width: 660 }}>
        <HeaderActions>
          <button type="button" className="w-80 shrink-0">
            Start review
          </button>
        </HeaderActions>
      </header>,
    );
    await expect.element(questionField()).toBeVisible();
    const control = page.getByRole("button", { name: "Start review" }).element();
    const field = questionField().element().closest("form")!;
    expect(field.getBoundingClientRect().left).toBeGreaterThanOrEqual(
      control.getBoundingClientRect().right,
    );
  });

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
    await expect.element(page.getByRole("button", { name: "New ticket" })).toHaveFocus();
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
    await expect.element(page.getByText("Checking the team's notes")).toBeVisible();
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
