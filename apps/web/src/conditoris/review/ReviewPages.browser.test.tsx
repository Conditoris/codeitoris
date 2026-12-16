import type { CodeitorisStatus } from "@conditoris/client/localApi";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "../../index.css";
import { render } from "../../../test/render";
import type { AuthorisationView } from "@conditoris/client/setup";
import type { ReviewCheckoutRequest, ReviewCheckoutView } from "@conditoris/client/reviewCheckout";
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
  tree: [] as string[],
  files: {} as Record<string, string>,
  fileReads: [] as string[],
  palette: [] as unknown[],
  project: null as { workspaceRoot: string } | null,
  checkout: null as ReviewCheckoutView | null,
  checkouts: [] as ReviewCheckoutRequest[],
  removed: [] as unknown[],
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
  useLocalCheckout: (() => state.project) as never,
}));
vi.mock(import("./reviewApi"), async (original) => ({
  ...(await original()),
  checkoutApi: {
    prepare: async (request: ReviewCheckoutRequest) => {
      state.checkouts.push(request);
      if (state.checkout === null) {
        throw new Error("Git couldn't fetch pull request #88 from origin.");
      }
      return state.checkout;
    },
    remove: async (request: unknown) => {
      state.removed.push(request);
    },
    file: async (_folder: string, _commit: string, path: string) => {
      const content = state.files[path];
      if (content === undefined) throw new Error(`No file ${path}`);
      return content;
    },
  },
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
    tree: async (_key: unknown, commit: string) => ({
      headSha: commit,
      files: state.tree.map((path) => ({ path, size: 10 })),
      truncated: false,
    }),
    file: async (_key: unknown, commit: string, path: string) => {
      state.fileReads.push(`${commit.slice(0, 1)}:${path}`);
      const content = state.files[path];
      if (content === undefined) throw new Error(`No file ${path}`);
      return { path, headSha: commit, size: content.length, content };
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

// Fifteen lines whose 10 to 12 are the patch's hunk below.
const claimsHead = [
  ...Array.from({ length: 9 }, (_, index) => `// header line ${index + 1}`),
  "fun border() {",
  "  val lock = region.lock",
  "}",
  "// footer 13",
  "// footer 14",
  "// footer 15",
]
  .map((line) => `${line}\n`)
  .join("");

/** A row of the Pierre tree, which renders in its own shadow root. */
function treeRow(path: string): HTMLElement | null {
  for (const host of document.querySelectorAll("*")) {
    const row = host.shadowRoot?.querySelector<HTMLElement>(`[data-item-path="${path}"]`);
    if (row) return row;
  }
  return null;
}

/** All text the diff viewers show, which render in their own shadow roots. */
function diffText(): string {
  return [...document.querySelectorAll("*")]
    .map((host) => host.shadowRoot?.textContent ?? "")
    .join("\n");
}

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
  state.tree = ["README.md", "art/claim-map.png", "src/Claims.kt", "src/Regions.kt"];
  state.files = {
    "src/Claims.kt": claimsHead,
    "src/Regions.kt": "object Regions\n",
    "README.md": "# Claims\n",
  };
  state.fileReads = [];
  state.palette = [];
  state.project = null;
  state.checkout = null;
  state.checkouts = [];
  state.removed = [];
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
    await expect
      .element(page.getByRole("tab", { name: "All changes" }))
      .toHaveAttribute("aria-selected", "true");
    await expect.element(page.getByRole("region", { name: "src/Claims.kt" })).toBeVisible();
    const tooLarge = page
      .getByRole("region", { name: "art/claim-map.png" })
      .getByText(/one too large to show here/);
    await expect.element(tooLarge).toBeVisible();
    await expect
      .element(tooLarge.getByRole("link", { name: "GitHub" }))
      .toHaveAttribute("href", "https://github.com/conditoris/claims/pull/88/files");
    await expect.poll(diffText).toContain("val lock = region.lock");
  });

  it("lists the changes in the tree, or the whole project with the changes marked in place", async () => {
    reset();
    state.pull = {
      pull: summary,
      reviews: [],
      threads: [
        {
          id: "T1",
          rootCommentId: 5,
          path: "src/Claims.kt",
          line: 11,
          side: "RIGHT",
          resolved: false,
          outdated: false,
          comments: [{ id: 5, author: "ben", body: "Why?", createdAt: "2026-12-09T09:00:00Z" }],
        },
      ],
    };
    await using _screen = await render(<PullReviewPage pullKey={key} />, {
      router: "/reviews/conditoris/claims/88",
    });
    const tree = page.getByRole("navigation", { name: "Pull request files" });
    await userEvent.click(tree.getByText(/^Changes/));
    await vi.waitFor(() => expect(treeRow("src/Claims.kt")).not.toBeNull());
    expect(treeRow("README.md")).toBeNull();
    expect(treeRow("src/Claims.kt")!.textContent).toContain("+1 -1 1");

    await userEvent.click(tree.getByText("All files"));
    await vi.waitFor(() => expect(treeRow("README.md")).not.toBeNull());
    expect(treeRow("src/Regions.kt")).not.toBeNull();
    // A changed file keeps its marks in the whole project.
    expect(treeRow("src/Claims.kt")!.textContent).toContain("+1 -1 1");
    expect(treeRow("src/Regions.kt")!.textContent).not.toContain("+");
  });

  it("opens a changed file whole, with its changes and threads in place", async () => {
    reset();
    state.pull = {
      pull: summary,
      reviews: [],
      threads: [
        {
          id: "T1",
          rootCommentId: 5,
          path: "src/Claims.kt",
          line: 11,
          side: "RIGHT",
          resolved: false,
          outdated: false,
          comments: [
            {
              id: 5,
              author: "ben",
              body: "Is the region lock shared?",
              createdAt: "2026-12-09T09:00:00Z",
            },
          ],
        },
      ],
    };
    await using _screen = await render(<PullReviewPage pullKey={key} />, {
      router: "/reviews/conditoris/claims/88",
    });
    await vi.waitFor(() => expect(treeRow("src/Claims.kt")).not.toBeNull());
    treeRow("src/Claims.kt")!.click();
    await expect
      .element(page.getByRole("tab", { name: "Claims.kt" }))
      .toHaveAttribute("aria-selected", "true");
    // Lines far from the hunk show too, read from the head commit.
    await expect.poll(diffText).toContain("// header line 1");
    expect(diffText()).toContain("// footer 15");
    expect(diffText()).toContain("val lock = Lock()");
    expect(state.fileReads).toContain("a:src/Claims.kt");
    await expect.element(page.getByText("Is the region lock shared?")).toBeVisible();
    await expect
      .element(page.getByRole("region", { name: "src/Claims.kt" }))
      .not.toBeInTheDocument();
  });

  it("opens a file the pull request leaves alone read-only at the head", async () => {
    reset();
    await using _screen = await render(<PullReviewPage pullKey={key} />, {
      router: "/reviews/conditoris/claims/88",
    });
    const tree = page.getByRole("navigation", { name: "Pull request files" });
    await userEvent.click(tree.getByText("All files"));
    await vi.waitFor(() => expect(treeRow("src/Regions.kt")).not.toBeNull());
    treeRow("src/Regions.kt")!.click();
    const contents = page.getByRole("textbox", { name: "Contents of src/Regions.kt" });
    await expect.element(contents).toHaveTextContent("object Regions");

    await userEvent.click(page.getByRole("button", { name: "Close Regions.kt" }));
    await expect.element(page.getByRole("tab", { name: "Regions.kt" })).not.toBeInTheDocument();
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

  it("reads every changed file from a checkout when the repository is a project here", async () => {
    reset();
    state.project = { workspaceRoot: "/work/claims" };
    const paths = Array.from({ length: 25 }, (_, index) => `src/File${index + 1}.kt`);
    state.checkout = {
      path: "/worktrees/claims/review-88-0a1b2c3d",
      commit: "a".repeat(40),
      mergeBase: "c".repeat(40),
      patch: paths
        .map(
          (path) =>
            `diff --git a/${path} b/${path}\nnew file mode 100644\nindex 0000000..1111111\n--- /dev/null\n+++ b/${path}\n@@ -0,0 +1 @@\n+object Claims\n`,
        )
        .join(""),
      binary: [],
      tree: ["README.md", ...paths],
    };
    await using _screen = await render(<PullReviewPage pullKey={key} />, {
      router: "/reviews/conditoris/claims/88",
    });
    const tree = page.getByRole("navigation", { name: "Pull request files" });
    await expect.element(tree.getByText("Changes (25)")).toBeVisible();
    expect(state.checkouts).toEqual([
      {
        folder: "/work/claims",
        repo: "conditoris/claims",
        number: 88,
        commit: "a".repeat(40),
        baseRef: "dev",
      },
    ]);
    expect(state.diffCommits).toEqual([]);
    await userEvent.click(page.getByRole("tab", { name: "All changes" }));
    await expect.element(page.getByRole("region", { name: "src/File25.kt" })).toBeVisible();
    await expect.element(page.getByText(/so this diff comes from GitHub/)).not.toBeInTheDocument();
  });

  it("falls back to GitHub's diff and says why when the checkout fails", async () => {
    reset();
    state.project = { workspaceRoot: "/work/claims" };
    await using _screen = await render(<PullReviewPage pullKey={key} />, {
      router: "/reviews/conditoris/claims/88",
    });
    await expect
      .element(page.getByText(/Couldn't check out #88 here, so this diff comes from GitHub/))
      .toBeVisible();
    await expect.element(page.getByText(/Git couldn't fetch pull request #88/)).toBeVisible();
    await userEvent.click(page.getByRole("tab", { name: "All changes" }));
    await expect.element(page.getByRole("region", { name: "src/Claims.kt" })).toBeVisible();
    expect(state.diffCommits).toEqual(["a".repeat(40)]);
    await userEvent.click(page.getByRole("button", { name: "Try the checkout again" }));
    await expect.poll(() => state.checkouts.length).toBe(2);
  });

  it("says when GitHub stopped listing at its file cap", async () => {
    reset();
    state.diff = { ...state.diff!, partial: true };
    await using _screen = await render(<PullReviewPage pullKey={key} />, {
      router: "/reviews/conditoris/claims/88",
    });
    await expect
      .element(page.getByText(/GitHub lists at most 3,000 files of a pull request/))
      .toBeVisible();
  });

  it("reads a merged pull request from GitHub and removes its checkout", async () => {
    reset();
    state.project = { workspaceRoot: "/work/claims" };
    state.pull = { pull: { ...summary, state: "merged" }, reviews: [], threads: [] };
    await using _screen = await render(<PullReviewPage pullKey={key} />, {
      router: "/reviews/conditoris/claims/88",
    });
    await userEvent.click(page.getByRole("tab", { name: "All changes" }));
    await expect.element(page.getByRole("region", { name: "src/Claims.kt" })).toBeVisible();
    expect(state.checkouts).toEqual([]);
    expect(state.removed).toEqual([{ folder: "/work/claims", number: 88 }]);
    await expect.element(page.getByText(/so this diff comes from GitHub/)).not.toBeInTheDocument();
  });

  it("says when the pull request doesn't exist", async () => {
    reset();
    await using _screen = await render(<PullReviewPage pullKey={null} />, {
      router: "/reviews/x/y/z",
    });
    await expect.element(page.getByText("No such pull request")).toBeVisible();
  });
});
