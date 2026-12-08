import type { CodeitorisStatus } from "@conditoris/client/localApi";
import type { LearningView, ProposalView, SkillView } from "@conditoris/client/memory";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "../index.css";
import { render } from "../../test/render";

const state = vi.hoisted(() => ({
  capability: "view" as "view" | "develop",
  vote: vi.fn<(id: string, vote: unknown) => Promise<never>>(),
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
      return { access: actual.memberAccess(networks, []), networks };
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
      personal: async () => [],
      secondLook: async () => [],
      usage: async () => [],
      suggestions: async () => ({ on: false, reason: "No model key is set." }) as const,
      detail: async () => ({ learning, chain: [learning] }),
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

import { useCodeitorisStatusStore } from "./codeitorisStatusStore";
import { LearningsPage } from "./learnings/LearningsPage";
import { SkillsPage } from "./skills/SkillsPage";

const signedIn: CodeitorisStatus = {
  backendUrl: "https://backend.example.com",
  account: { state: "signed-in", session: null },
  reachability: { reachable: true, checkedAt: "2026-01-01T00:00:00.000Z" },
  signIn: { phase: "idle" },
};

function renderAs(capability: "view" | "develop", element: ReactNode) {
  state.capability = capability;
  useCodeitorisStatusStore.setState({ status: signedIn, loadError: null });
  return render(element);
}

describe("LearningsPage", () => {
  it("lets a view-only member veto but not raise a search-only learning", async () => {
    await using _screen = await renderAs("view", <LearningsPage />);
    await userEvent.click(page.getByRole("button", { name: /The spawn shop reloads/ }));
    await expect.element(page.getByRole("button", { name: "Veto" })).toBeVisible();
    await expect.element(page.getByText("Only when an agent searches")).toBeVisible();
    expect(page.getByRole("combobox").query()).toBeNull();
    await expect.element(page.getByText(/Tidy-up suggestions are off/)).toBeVisible();
  });

  it("offers a developer every priority", async () => {
    await using _screen = await renderAs("develop", <LearningsPage />);
    await userEvent.click(page.getByRole("button", { name: /The spawn shop reloads/ }));
    await expect.element(page.getByRole("combobox")).toBeVisible();
  });
});

describe("SkillsPage", () => {
  it("shows a view-only member the proposal with no vote or propose buttons", async () => {
    await using _screen = await renderAs("view", <SkillsPage />);
    await expect.element(page.getByRole("heading", { name: "lang-sync" })).toBeVisible();
    await expect.element(page.getByText(/Voting needs develop access/)).toBeVisible();
    expect(page.getByRole("button", { name: "Up-vote" }).query()).toBeNull();
    expect(page.getByRole("button", { name: "Propose a skill" }).query()).toBeNull();
  });

  it("asks a developer for their vote on the revision they read", async () => {
    state.vote.mockRejectedValue(new Error("This proposal was revised meanwhile."));
    await using _screen = await renderAs("develop", <SkillsPage />);
    await expect.element(page.getByText(/Waiting for your vote/)).toBeVisible();
    await userEvent.click(page.getByRole("button", { name: "Up-vote" }));
    expect(state.vote).toHaveBeenCalledWith("p1", { up: true, revision: 1 });
    await expect.element(page.getByText("This proposal was revised meanwhile.")).toBeVisible();
  });
});
