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

import { CodeitorisApiError } from "../codeitorisApi";
import { useCodeitorisStatusStore } from "../codeitorisStatusStore";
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

async function openAndAsk(question = "Which version of survival is live?") {
  useCodeitorisStatusStore.setState({ status: signedIn, loadError: null });
  useAskStore.setState({ open: false });
  const screen = await render(<AskDialog />);
  await userEvent.keyboard("{Control>}/{/Control}");
  await userEvent.fill(page.getByRole("textbox", { name: "Question" }), question);
  await userEvent.click(page.getByRole("button", { name: "Ask", exact: true }));
  return screen;
}

describe("AskDialog", () => {
  it("opens a learning source on the Learnings page", async () => {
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
    state.ask.mockResolvedValue(answer);
    await using screen = await openAndAsk();
    await expect.element(page.getByText("Restart runbook")).toBeVisible();
    expect(page.getByRole("button", { name: "Restart runbook" }).query()).toBeNull();
    await userEvent.click(page.getByRole("button", { name: "folia-port" }));
    expect(screen.router?.state.location.pathname).toBe("/skills");
    expect(screen.router?.state.location.search).toEqual({ skill: "s1" });
  });

  it("starts a chat with the follow-up prompt in a local project of the answer's project", async () => {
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
    state.ask.mockRejectedValue(
      new CodeitorisApiError({ status: 503, code: "ask.off", detail: "Off." }),
    );
    await using _screen = await openAndAsk();
    await expect.element(page.getByText("The ask bar is off")).toBeVisible();
    expect(page.getByRole("button", { name: "Try again" }).query()).toBeNull();
  });
});
