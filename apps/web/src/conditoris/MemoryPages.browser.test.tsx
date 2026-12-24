import type { CodeitorisStatus } from "@conditoris/client/localApi";
import type {
  LearningView,
  ProposalView,
  RecordedView,
  SkillView,
} from "@conditoris/client/memory";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import type { SuggestionsState } from "./learnings/learningsApi";
import "../index.css";
import { render } from "../../test/render";

const state = vi.hoisted(() => ({
  capability: "view" as "view" | "develop",
  vote: vi.fn<(id: string, vote: unknown) => Promise<never>>(),
  record: vi.fn<(request: unknown, dryRun: boolean) => Promise<RecordedView>>(),
  move: vi.fn<(id: string, scope: unknown) => Promise<never>>(),
  personal: [] as LearningView[],
  suggestions: null as SuggestionsState | null,
  acceptSuggestion: vi.fn<(id: string, decision: unknown) => Promise<never>>(),
}));

vi.mock(import("~/components/ui/sidebar"), async (original) => ({
  ...(await original()),
  SidebarInset: (({ children }: { children: ReactNode }) => <main>{children}</main>) as never,
}));
vi.mock(import("./memberAccess"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    loadMemberAccess: async () => {
      const networks = [{ slug: "north", displayName: "North", capability: state.capability }];
      return { access: actual.memberAccess(networks, []), networks, projects: [] };
    },
  };
});

const learning: LearningView = {
  id: "l1",
  scope: { level: "network", label: "North", network: "north" },
  kind: "fact",
  text: "The spawn shop reloads prices with /shop reload prices.",
  triggers: [],
  priority: 3,
  status: "live",
  author: { name: "Rosa", memberId: "m2" },
  evidence: [],
  createdAt: "2026-12-01T00:00:00Z",
  useCount: 17,
  tokens: 22,
  cost: 374,
  secondLook: { state: "not_needed" },
  mine: false,
};

vi.mock(import("./learnings/learningsApi"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    learningsApi: {
      ...actual.learningsApi,
      list: async (status: string) => (status === "live" ? [learning] : []),
      personal: async () => state.personal,
      secondLook: async () => [],
      usage: async () => [],
      suggestions: async (): Promise<SuggestionsState> =>
        state.suggestions ?? {
          on: false,
          reason: "Tidy-up suggestions are off because no API key is set on the backend.",
        },
      acceptSuggestion: (id: string, decision: unknown) => state.acceptSuggestion(id, decision),
      detail: async (id: string) => {
        const found = [learning, ...state.personal].find((item) => item.id === id) ?? learning;
        return { learning: found, chain: [found] };
      },
      record: (request: unknown, dryRun: boolean) => state.record(request, dryRun),
      moveToTeam: (id: string, scope: unknown) => state.move(id, scope),
    },
  };
});

const skill: SkillView = {
  id: "s1",
  name: "folia-port",
  description: "Ports a plugin to Folia.",
  scope: "network:north",
  status: "active",
  version: 2,
  useCount: 112,
  createdAt: "2026-12-01T00:00:00Z",
  updatedAt: "2026-12-01T00:00:00Z",
};

const proposal: ProposalView = {
  summary: {
    id: "p1",
    kind: "new",
    name: "lang-sync",
    description: "Keeps lang files in step across networks.",
    scope: "network:north",
    state: "open",
    revision: 1,
    authorName: "seed",
    authorId: "seed",
    myVote: null,
    byAgent: false,
    seed: true,
    tally: { up: 0, down: 0, net: 0, threshold: 2, passes: false, waitingOn: ["2 more up-votes"] },
    createdAt: "2026-12-01T00:00:00Z",
    updatedAt: "2026-12-01T00:00:00Z",
  },
  body: "Run `git diff` first.",
  rationale: "Mined from past sessions.",
  diff: "@@ -0,0 +1,1 @@\n+Run `git diff` first.\n",
  commands: [{ line: 1, text: "Run `git diff` first.", kinds: ["command"], added: true }],
  votes: [],
  revisions: [],
  discussion: [],
};

vi.mock(import("./skills/skillsApi"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    skillsApi: {
      ...actual.skillsApi,
      list: async () => [skill],
      proposals: async () => [proposal.summary],
      proposal: async () => proposal,
      vote: (id: string, vote: unknown) => state.vote(id, vote),
    },
  };
});
vi.mock(import("./codeitorisApi"), async (original) => {
  const actual = await original();
  return { ...actual, codeitorisApi: { ...actual.codeitorisApi, skillDisk: async () => [] } };
});

import { CodeitorisApiError } from "./codeitorisApi";
import { useCodeitorisStatusStore } from "./codeitorisStatusStore";
import { LearningsPage } from "./learnings/LearningsPage";
import { SkillsPage } from "./skills/SkillsPage";

const signedIn: CodeitorisStatus = {
  backendUrl: "https://backend.example.com",
  account: { state: "signed-in", session: null },
  reachability: { reachable: true, checkedAt: "2026-01-01T00:00:00.000Z" },
  signIn: { phase: "idle" },
};

const recorded = (outcome: RecordedView["outcome"], masked = false): RecordedView => ({
  outcome,
  id: outcome === "preview" ? null : "l9",
  scope: "North",
  text: "Deploy with the [secret] token from the vault.",
  masked,
  note: "",
});

async function fillLearning() {
  await userEvent.click(page.getByRole("button", { name: "Record a learning" }));
  await userEvent.fill(
    page.getByLabelText("The learning"),
    "Deploy with the token from the vault.",
  );
  await userEvent.click(page.getByRole("button", { name: "Preview" }));
}

const showView = (name: string) =>
  userEvent.click(
    page.getByRole("group", { name: "Show" }).getByRole("button", { name: new RegExp(`^${name}`) }),
  );

async function renderAs(
  capability: "view" | "develop",
  element: ReactNode,
  personal: LearningView[] = [],
  path = "/",
  suggestions: SuggestionsState | null = null,
) {
  await page.viewport(1280, 800);
  state.capability = capability;
  state.personal = personal;
  state.record.mockReset();
  state.move.mockReset();
  state.suggestions = suggestions;
  state.acceptSuggestion.mockReset();
  state.acceptSuggestion.mockReturnValue(new Promise<never>(() => {}));
  useCodeitorisStatusStore.setState({ status: signedIn, loadError: null });
  return render(element, { router: path });
}

describe("LearningsPage", () => {
  it("lets a view-only member veto but not raise a search-only learning", async () => {
    await using _screen = await renderAs("view", <LearningsPage />);
    await userEvent.click(page.getByRole("button", { name: /The spawn shop reloads/ }));
    await expect.element(page.getByRole("button", { name: "Veto" })).toBeVisible();
    await expect.element(page.getByText("Only when an agent searches")).toBeVisible();
    expect(page.getByRole("combobox").query()).toBeNull();
    await showView("To review");
    await expect.element(page.getByText(/Tidy-up suggestions are off/)).toBeVisible();
  });

  it("groups learnings by where they apply and links the other tab", async () => {
    await using _screen = await renderAs("view", <LearningsPage />, [], "/learnings");
    await expect.element(page.getByRole("heading", { name: /^North/ })).toBeVisible();
    const tabs = page.getByRole("navigation", { name: "Knowledge", exact: true });
    await expect
      .element(tabs.getByRole("link", { name: "Learnings" }))
      .toHaveAttribute("aria-current", "page");
    await expect
      .element(tabs.getByRole("link", { name: "Skills" }))
      .toHaveAttribute("href", "/skills");
  });

  it("shows the list or the learning, not both, in a narrow window", async () => {
    await using _screen = await renderAs("view", <LearningsPage />);
    await page.viewport(600, 800);
    await userEvent.click(page.getByRole("button", { name: /The spawn shop reloads/ }));
    await expect.element(page.getByLabelText("Search learnings")).not.toBeVisible();
    await userEvent.click(page.getByRole("button", { name: "Back to the list" }));
    await expect.element(page.getByLabelText("Search learnings")).toBeVisible();
  });

  it("offers a developer every priority", async () => {
    await using _screen = await renderAs("develop", <LearningsPage />);
    await userEvent.click(page.getByRole("button", { name: /The spawn shop reloads/ }));
    await expect.element(page.getByRole("combobox")).toBeVisible();
  });

  it("opens the learning a link names", async () => {
    await using _screen = await renderAs("view", <LearningsPage />, [], "/learnings?learning=l1");
    await expect.element(page.getByRole("button", { name: "Veto" })).toBeVisible();
  });
});

describe("Recording a learning", () => {
  it("is not offered to a view-only member", async () => {
    await using _screen = await renderAs("view", <LearningsPage />);
    await expect.element(page.getByText(/The spawn shop reloads/)).toBeVisible();
    expect(page.getByRole("button", { name: "Record a learning" }).query()).toBeNull();
  });

  it("previews the masked text before it saves anything", async () => {
    await using _screen = await renderAs("develop", <LearningsPage />);
    state.record.mockImplementation(async (_request, dryRun) =>
      recorded(dryRun ? "preview" : "recorded", true),
    );
    await fillLearning();
    await expect.element(page.getByText("Part of it was masked")).toBeVisible();
    expect(state.record).toHaveBeenCalledTimes(1);
    expect(state.record.mock.calls[0]?.[1]).toBe(true);
    await userEvent.click(page.getByRole("button", { name: "Record it" }));
    await expect.element(page.getByRole("heading", { name: "Recorded" })).toBeVisible();
    expect(state.record.mock.calls[1]?.[1]).toBe(false);
  });

  it("says plainly when the text still holds a secret, and when the hourly cap is hit", async () => {
    await using _screen = await renderAs("develop", <LearningsPage />);
    state.record.mockRejectedValueOnce(
      new CodeitorisApiError({ status: 400, code: "learning.secret", detail: "Remove the key." }),
    );
    await fillLearning();
    await expect.element(page.getByText("This still looks like a secret")).toBeVisible();
    state.record.mockRejectedValueOnce(
      new CodeitorisApiError({ status: 429, code: null, detail: "Try again later." }),
    );
    await userEvent.click(page.getByRole("button", { name: "Preview" }));
    await expect.element(page.getByText("You reached the hourly limit")).toBeVisible();
  });

  it("moves a personal learning to the team", async () => {
    const mine: LearningView = {
      ...learning,
      id: "p1",
      scope: { level: "personal", label: "Personal" },
      text: "I like small commits.",
      priority: 1,
      mine: true,
    };
    await using _screen = await renderAs("develop", <LearningsPage />, [mine]);
    state.move.mockRejectedValue(new Error("Someone moved it first."));
    await showView("Yours");
    await userEvent.click(page.getByRole("button", { name: /I like small commits/ }));
    await userEvent.click(page.getByRole("button", { name: "Move to team" }));
    await userEvent.click(page.getByRole("button", { name: "Move", exact: true }));
    expect(state.move).toHaveBeenCalledWith("p1", { level: "global", paths: [] });
    await expect.element(page.getByText("Someone moved it first.")).toBeVisible();
  });

  it("does not offer a view-only member the move", async () => {
    const mine: LearningView = {
      ...learning,
      id: "p1",
      scope: { level: "personal", label: "Personal" },
      text: "I like small commits.",
      mine: true,
    };
    await using _screen = await renderAs("view", <LearningsPage />, [mine]);
    await showView("Yours");
    await userEvent.click(page.getByRole("button", { name: /I like small commits/ }));
    await expect.element(page.getByRole("button", { name: "Edit" })).toBeVisible();
    expect(page.getByRole("button", { name: "Move to team" }).query()).toBeNull();
  });
});

describe("SkillsPage", () => {
  it("shows a view-only member the proposal with no vote or propose buttons", async () => {
    await using _screen = await renderAs("view", <SkillsPage />);
    await showView("Proposals");
    await expect.element(page.getByRole("heading", { name: "lang-sync" })).toBeVisible();
    await expect.element(page.getByText(/Voting needs develop access/)).toBeVisible();
    expect(page.getByRole("button", { name: "Up-vote" }).query()).toBeNull();
    expect(page.getByRole("button", { name: "Propose a skill" }).query()).toBeNull();
  });

  it("asks a developer for their vote on the revision they read", async () => {
    state.vote.mockRejectedValue(new Error("This proposal was revised meanwhile."));
    await using _screen = await renderAs("develop", <SkillsPage />);
    await expect.element(page.getByText(/Waiting for your vote/)).toBeVisible();
    await userEvent.click(page.getByRole("button", { name: "Up-vote", exact: true }));
    expect(state.vote).toHaveBeenCalledWith("p1", { up: true, revision: 1 });
    await expect.element(page.getByText("This proposal was revised meanwhile.")).toBeVisible();
  });
});

describe("Tidy-up suggestions", () => {
  const other: LearningView = {
    ...learning,
    id: "l2",
    text: "Shop prices reload with the shop reload command.",
  };
  const suggestionsWith = (
    view: Partial<Extract<SuggestionsState, { on: true }>["view"]>,
  ): SuggestionsState => ({
    on: true,
    view: {
      state: "on",
      running: false,
      spentTodayUsd: 0.1,
      dailyCapUsd: 1,
      lastRunAt: "2026-12-09T10:00:00Z",
      suggestions: [
        {
          id: "s1",
          kind: "merge",
          learnings: [learning, other],
          proposedText: "Reload shop prices with /shop reload prices.",
          reason: "Both say how to reload shop prices.",
          state: "open",
          createdAt: "2026-12-09T10:00:00Z",
        },
      ],
      ...view,
    },
  });

  it("shows a developer what a merge replaces before it merges with edited text", async () => {
    await using _screen = await renderAs(
      "develop",
      <LearningsPage />,
      [],
      "/",
      suggestionsWith({}),
    );
    await showView("To review");
    await userEvent.click(page.getByRole("button", { name: /Both say how to reload/ }));
    await userEvent.fill(
      page.getByLabelText("Merged learning"),
      "Reload prices with /shop reload.",
    );
    await userEvent.click(page.getByRole("button", { name: "Merge" }));
    expect(state.acceptSuggestion).not.toHaveBeenCalled();
    const review = page.getByRole("group", { name: "Check the merge" });
    await expect
      .element(review.getByText("Shop prices reload with the shop reload command."))
      .toBeVisible();
    await expect.element(review.getByText("By this new learning, with your edits")).toBeVisible();
    await userEvent.click(page.getByRole("button", { name: "Confirm merge" }));
    expect(state.acceptSuggestion).toHaveBeenCalledWith("s1", {
      text: "Reload prices with /shop reload.",
    });
  });

  it("tells a view-only member that merging needs develop", async () => {
    await using _screen = await renderAs("view", <LearningsPage />, [], "/", suggestionsWith({}));
    await showView("To review");
    await userEvent.click(page.getByRole("button", { name: /Both say how to reload/ }));
    await expect.element(page.getByText(/Merging needs develop access/)).toBeVisible();
    expect(page.getByRole("button", { name: "Merge" }).query()).toBeNull();
    expect(page.getByRole("button", { name: "Look now" }).query()).toBeNull();
  });

  it("says when the spend cap holds the rest back and nothing is open", async () => {
    await using _screen = await renderAs(
      "develop",
      <LearningsPage />,
      [],
      "/",
      suggestionsWith({ state: "cap-reached", suggestions: [] }),
    );
    await showView("To review");
    await expect.element(page.getByText(/spend cap is used up/)).toBeVisible();
    await expect.element(page.getByText("Nothing to tidy right now.")).toBeVisible();
    await expect.element(page.getByRole("button", { name: "Look now" })).toBeDisabled();
  });
});
