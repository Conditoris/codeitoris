import type { CodeitorisStatus } from "@conditoris/client/localApi";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "../../index.css";
import { render } from "../../../test/render";
import type { AuthorisationView } from "@conditoris/client/setup";
import type {
  PullDiffView,
  PullSummaryView,
  PullView,
  ReviewDraftRequest,
  ReviewDraftView,
  ReviewPreview,
  ReviewSubmission,
} from "./githubSchemas";

const state = vi.hoisted(() => ({
  authorisation: { state: "ready", authorisedLogin: "ana" } as AuthorisationView,
  waiting: [] as PullSummaryView[],
  pull: null as PullView | null,
  previews: [] as ReviewSubmission[],
  submitted: [] as ReviewSubmission[],
  saved: { body: "", comments: [] } as ReviewDraftView,
  saves: [] as ReviewDraftRequest[],
  merged: [] as string[],
  started: 0,
  opened: [] as string[],
  capability: "deploy" as "view" | "develop" | "deploy",
  diff: null as PullDiffView | null,
  diffCommits: [] as string[],
  palette: [] as unknown[],
}));

vi.mock(import("~/components/ui/sidebar"), async (original) => ({
  ...(await original()),
  SidebarInset: (({ children }: { children: ReactNode }) => <main>{children}</main>) as never,
}));
vi.mock(import("~/commandPaletteBus"), async (original) => ({
  ...(await original()),
  openCommandPalette: (detail?: unknown) => {
    state.palette.push(detail);
  },
}));
vi.mock(import("~/localApi"), async (original) => ({
  ...(await original()),
  ensureLocalApi: (() => ({
    shell: {
      openExternal: async (url: string) => {
        state.opened.push(url);
      },
    },
  })) as never,
}));
vi.mock(import("../memberAccess"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    loadMemberAccess: async () => {
      const networks = [{ slug: "north", displayName: "North", capability: state.capability }];
      const projects = [
        { slug: "north", displayName: "North", repos: [{ name: "conditoris/claims" }] },
      ] as never;
      return { access: actual.memberAccess(networks, projects), networks, projects };
    },
  };
});
vi.mock(import("./PullDiffSource"), async (original) => ({
  ...(await original()),
  useLocalCheckout: () => null,
}));
vi.mock(import("./reviewApi"), async (original) => ({
  ...(await original()),
  reviewApi: {
    authorisation: async () => state.authorisation,
    startAuthorisation: async () => {
      state.started++;
      return "https://github.com/login/oauth/authorize?state=x";
    },
    openGitHubLinks: async () => {
      state.opened.push("account links");
    },
    waiting: async () => state.waiting,
    pull: async () => state.pull!,
    diff: async (_key: unknown, commit: string) => {
      state.diffCommits.push(commit);
      if (state.diff === null) throw new Error("GitHub could not be reached.");
      return state.diff;
    },
    preview: async (_key: unknown, submission: ReviewSubmission): Promise<ReviewPreview> => {
      state.previews.push(submission);
      return {
        event: submission.event.toUpperCase(),
        commitId: submission.commitId,
        body: submission.body,
        comments: [],
        postsAs: "ana",
        refusal:
          submission.event === "approve"
            ? "You opened this pull request, so someone else approves it."
            : null,
      };
    },
    submit: async (_key: unknown, submission: ReviewSubmission) => {
      state.submitted.push(submission);
      return {
        id: 1,
        author: "ana",
        state: "COMMENTED",
        body: submission.body,
        commitId: null,
        submittedAt: null,
      };
    },
    draft: async () => state.saved,
    saveDraft: async (_key: unknown, draft: ReviewDraftRequest) => {
      state.saves.push(draft);
      return { ...draft, updatedAt: "2026-12-09T10:00:00Z" };
    },
    discardDraft: async () => undefined,
    reply: async () => ({ id: 2, author: "ana", body: "ok", createdAt: "2026-12-09T10:00:00Z" }),
    setResolved: async () => state.pull!.threads[0]!,
    merge: async (_key: unknown, sha: string) => {
      state.merged.push(sha);
      return { method: "squash", pull: { ...state.pull!.pull, state: "merged" } };
    },
  },
}));

import { useCodeitorisStatusStore } from "../codeitorisStatusStore";
import { PullReviewPage } from "./PullReviewPage";
import { ReviewsPage } from "./ReviewsPage";

const signedIn: CodeitorisStatus = {
  backendUrl: "https://backend.example.com",
  account: { state: "signed-in", session: null },
  reachability: { reachable: true, checkedAt: "2026-01-01T00:00:00.000Z" },
  signIn: { phase: "idle" },
};

const summary: PullSummaryView = {
  repo: "conditoris/claims",
  number: 88,
  title: "Fix claim borders at region edges",
  state: "open",
  draft: false,
  author: "ben",
  url: "https://github.com/conditoris/claims/pull/88",
  headRef: "feat/sun-412",
  baseRef: "dev",
  headSha: "a".repeat(40),
  approved: false,
  updatedAt: "2026-12-09T09:00:00Z",
};

function reset() {
  state.authorisation = { state: "ready", authorisedLogin: "ana" };
  state.waiting = [];
  state.pull = { pull: summary, reviews: [], threads: [] };
  state.previews = [];
  state.submitted = [];
  state.saved = { body: "", comments: [] };
  state.saves = [];
  state.merged = [];
  state.started = 0;
  state.opened = [];
  state.capability = "deploy";
  state.diff = {
    baseSha: "c".repeat(40),
    headSha: "a".repeat(40),
    partial: false,
    files: [
      {
        path: "src/Claims.kt",
        status: "modified",
        patch:
          "@@ -10,3 +10,3 @@\n fun border() {\n-  val lock = Lock()\n+  val lock = region.lock\n }",
      },
      { path: "art/claim-map.png", status: "added", patch: null },
    ],
  };
  state.diffCommits = [];
  state.palette = [];
  useCodeitorisStatusStore.setState({ status: signedIn, loadError: null });
}

describe("ReviewsPage", () => {
  it("lists what waits for the member's review", async () => {
    reset();
    state.waiting = [summary];
    await using _screen = await render(<ReviewsPage />, { router: "/reviews" });
    await expect.element(page.getByText("Fix claim borders at region edges")).toBeVisible();
    await expect
      .element(page.getByRole("link", { name: /Fix claim borders/ }))
      .toHaveAttribute("href", "/reviews/conditoris/claims/88");
    await expect.element(page.getByText("Reviewing as @ana")).toBeVisible();
  });

  it("says when nothing waits", async () => {
    reset();
    await using _screen = await render(<ReviewsPage />, { router: "/reviews" });
    await expect.element(page.getByText("Nothing waits for your review")).toBeVisible();
  });

  it("offers to link GitHub on the dashboard when no account is linked", async () => {
    reset();
    state.authorisation = { state: "not-linked" };
    await using _screen = await render(<ReviewsPage />, { router: "/reviews" });
    await userEvent.click(page.getByRole("button", { name: "Link GitHub" }));
    await expect.poll(() => state.opened).toEqual(["account links"]);
    await expect.element(page.getByText(/Waiting for you to finish in the browser/)).toBeVisible();
  });

  it("authorises again when the authorisation expired", async () => {
    reset();
    state.authorisation = { state: "expired", linkedLogin: "ana" };
    await using _screen = await render(<ReviewsPage />, { router: "/reviews" });
    await expect.element(page.getByText("Your GitHub authorisation expired")).toBeVisible();
    await userEvent.click(page.getByRole("button", { name: "Authorise again" }));
    await expect
      .poll(() => state.opened)
      .toEqual(["https://github.com/login/oauth/authorize?state=x"]);
    expect(state.started).toBe(1);
  });

  it("tells the member when the backend has no GitHub App", async () => {
    reset();
    state.authorisation = { state: "off" };
    await using _screen = await render(<ReviewsPage />, { router: "/reviews" });
    await expect.element(page.getByText("GitHub isn't set up on this backend")).toBeVisible();
    await expect.element(page.getByRole("button", { name: "Check again" })).toBeVisible();
  });

  it("offers no button when only an admin can make linked accounts visible", async () => {
    reset();
    state.authorisation = { state: "links-unavailable" };
    await using _screen = await render(<ReviewsPage />, { router: "/reviews" });
    await expect.element(page.getByText(/nothing to do on your side/)).toBeVisible();
    expect(
      page.getByRole("button", { name: /Check again|Codeitoris page|Link|Authorise/ }).elements(),
    ).toHaveLength(0);
  });
});

const key = { owner: "conditoris", name: "claims", number: 88 };

describe("PullReviewPage", () => {
  it("shows what will be posted before it posts the review", async () => {
    reset();
    await using _screen = await render(<PullReviewPage pullKey={key} />, {
      router: "/reviews/conditoris/claims/88",
    });
    await expect
      .element(page.getByRole("heading", { name: "Fix claim borders at region edges" }))
      .toBeVisible();
    await userEvent.fill(page.getByRole("textbox", { name: "Review summary" }), "Looks right");
    await userEvent.click(page.getByRole("button", { name: "Check what will be posted" }));
    await expect.element(page.getByRole("heading", { name: "What goes to GitHub" })).toBeVisible();
    expect(state.submitted).toEqual([]);
    await userEvent.click(page.getByRole("button", { name: "Submit review" }));
    await expect.poll(() => state.submitted.length).toBe(1);
    expect(state.submitted[0]).toMatchObject({
      event: "comment",
      body: "Looks right",
      commitId: "a".repeat(40),
    });
  });

  it("picks up the saved draft and saves what the member writes", async () => {
    reset();
    state.saved = {
      event: "request_changes",
      body: "Half done",
      comments: [
        {
          path: "src/Claims.kt",
          line: 12,
          side: "RIGHT",
          body: "Check the edge",
          commitId: "a".repeat(40),
        },
      ],
    };
    await using _screen = await render(<PullReviewPage pullKey={key} />, {
      router: "/reviews/conditoris/claims/88",
    });
    const summaryBox = page.getByRole("textbox", { name: "Review summary" });
    await expect.element(summaryBox).toHaveValue("Half done");
    await expect.element(page.getByRole("radio", { name: /Request changes/ })).toBeChecked();
    await expect.element(page.getByText("line 12: Check the edge")).toBeVisible();

    await userEvent.fill(summaryBox, "All done");
    await expect
      .poll(() => state.saves.at(-1), { timeout: 3000 })
      .toEqual({
        event: "request_changes",
        body: "All done",
        comments: [
          {
            path: "src/Claims.kt",
            line: 12,
            side: "RIGHT",
            body: "Check the edge",
            commitId: "a".repeat(40),
          },
        ],
      });
  });

  it("won't submit comments written on an older commit", async () => {
    reset();
    state.saved = {
      body: "",
      comments: [
        { path: "src/Claims.kt", line: 12, side: "RIGHT", body: "Old", commitId: "b".repeat(40) },
      ],
    };
    await using _screen = await render(<PullReviewPage pullKey={key} />, {
      router: "/reviews/conditoris/claims/88",
    });
    await expect.element(page.getByText("line 12, outdated: Old")).toBeVisible();
    await expect.element(page.getByText(/1 comment was written on an older commit/)).toBeVisible();
    await expect
      .element(page.getByRole("button", { name: "Check what will be posted" }))
      .toBeDisabled();
  });

  it("shows why an approval would be refused and won't send it", async () => {
    reset();
    await using _screen = await render(<PullReviewPage pullKey={key} />, {
      router: "/reviews/conditoris/claims/88",
    });
    await userEvent.click(page.getByRole("radio", { name: /Approve/ }));
    await userEvent.click(page.getByRole("button", { name: "Check what will be posted" }));
    await expect
      .element(page.getByText("You opened this pull request, so someone else approves it."))
      .toBeVisible();
    await expect.element(page.getByRole("button", { name: "Submit review" })).toBeDisabled();
  });

  it("merges the head the member confirmed, only with deploy", async () => {
    reset();
    await using _screen = await render(<PullReviewPage pullKey={key} />, {
      router: "/reviews/conditoris/claims/88",
    });
    await userEvent.click(page.getByRole("button", { name: "Merge", exact: true }));
    await userEvent.click(
      page.getByRole("alertdialog").getByRole("button", { name: "Merge", exact: true }),
    );
    await expect.poll(() => state.merged).toEqual(["a".repeat(40)]);
  });

  it("hides merging without deploy", async () => {
    reset();
    state.capability = "develop";
    await using _screen = await render(<PullReviewPage pullKey={key} />, {
      router: "/reviews/conditoris/claims/88",
    });
    await expect
      .element(page.getByRole("button", { name: "Check what will be posted" }))
      .toBeVisible();
    await expect
      .element(page.getByRole("button", { name: "Merge", exact: true }))
      .not.toBeInTheDocument();
  });

  it("replies and resolves threads as the member", async () => {
    reset();
    state.pull = {
      pull: summary,
      reviews: [],
      threads: [
        {
          id: "T1",
          rootCommentId: 5,
          path: "src/Claims.kt",
          line: 12,
          side: "RIGHT",
          resolved: false,
          outdated: false,
          comments: [
            {
              id: 5,
              author: "ben",
              body: "Why a new lock? [see](file:///etc/passwd) [docs](https://example.com/lock)",
              createdAt: "2026-12-09T09:00:00Z",
            },
          ],
        },
      ],
    };
    await using _screen = await render(<PullReviewPage pullKey={key} />, {
      router: "/reviews/conditoris/claims/88",
    });
    await expect.element(page.getByText(/Why a new lock?/)).toBeVisible();
    await expect.element(page.getByRole("link", { name: "docs" })).toBeVisible();
    await expect.element(page.getByRole("link", { name: "see" })).not.toBeInTheDocument();
    await expect.element(page.getByRole("button", { name: "Resolve" })).toBeEnabled();
    await userEvent.click(page.getByRole("button", { name: "Reply" }));
    await expect.element(page.getByRole("textbox", { name: "Reply" })).toBeVisible();
  });

  it("reads the diff from GitHub when the repository isn't a project here", async () => {
    reset();
    await using _screen = await render(<PullReviewPage pullKey={key} />, {
      router: "/reviews/conditoris/claims/88",
    });
    await expect
      .element(
        page.getByText("conditoris/claims isn't a project here, so this diff comes from GitHub."),
      )
      .toBeVisible();
    expect(state.diffCommits).toEqual(["a".repeat(40)]);
    const files = page.getByRole("navigation", { name: "Changed files" });
    const claims = files.getByRole("button", { name: /Claims\.kt/ });
    await expect.element(claims.getByText("+1", { exact: true })).toBeVisible();
    await expect.element(claims.getByText("-1", { exact: true })).toBeVisible();
    await expect.element(page.getByRole("heading", { name: "src/Claims.kt" })).toBeVisible();

    await userEvent.click(files.getByRole("button", { name: /claim-map\.png/ }));
    const tooLarge = page.getByText(/one too large to show here/);
    await expect.element(tooLarge).toBeVisible();
    await expect
      .element(tooLarge.getByRole("link", { name: "GitHub" }))
      .toHaveAttribute("href", "https://github.com/conditoris/claims/pull/88/files");
  });

  it("opens the add project flow from the GitHub diff note", async () => {
    reset();
    await using _screen = await render(<PullReviewPage pullKey={key} />, {
      router: "/reviews/conditoris/claims/88",
    });
    await expect.element(page.getByText(/so this diff comes from GitHub/)).toBeVisible();
    await userEvent.click(page.getByRole("button", { name: "Add project" }).first());
    expect(state.palette).toEqual([{ open: "add-project" }]);
  });

  it("offers to try again when GitHub's diff doesn't load", async () => {
    reset();
    state.diff = null;
    await using _screen = await render(<PullReviewPage pullKey={key} />, {
      router: "/reviews/conditoris/claims/88",
    });
    await expect.element(page.getByText("Couldn't load the diff")).toBeVisible();
    await expect.element(page.getByRole("button", { name: "Try again" })).toBeVisible();
  });

  it("says when the pull request doesn't exist", async () => {
    reset();
    await using _screen = await render(<PullReviewPage pullKey={null} />, {
      router: "/reviews/x/y/z",
    });
    await expect.element(page.getByText("No such pull request")).toBeVisible();
  });
});
