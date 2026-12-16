import type { FileDiffMetadata } from "@pierre/diffs";
import { describe, expect, it } from "vite-plus/test";

import { getRenderablePatch } from "~/lib/diffRendering";

import type { ReviewView, ThreadView } from "./githubSchemas";
import {
  EMPTY_REVIEW,
  fromSavedDraft,
  isEmptyReview,
  toDraftRequest,
  type DraftComment,
  gitHubRepoOfRemote,
  latestVerdicts,
  newSideText,
  parsePullRef,
  pullKeyOf,
  pullState,
  outdatedBlocker,
  submissionBlocker,
  threadsByPath,
  toSubmission,
  unifiedPatchOf,
} from "./reviewModel";

const draft = (overrides: Partial<DraftComment> = {}): DraftComment => ({
  id: "d1",
  path: "src/Claims.kt",
  side: "RIGHT",
  line: 12,
  startLine: null,
  body: "  Use the region's own lock  ",
  suggestion: null,
  commitId: "a".repeat(40),
  ...overrides,
});

const thread = (overrides: Partial<ThreadView>): ThreadView => ({
  id: "T1",
  rootCommentId: 1,
  path: "a.kt",
  line: 3,
  side: "RIGHT",
  resolved: false,
  outdated: false,
  comments: [],
  ...overrides,
});

const review = (author: string, state: string, submittedAt: string): ReviewView => ({
  id: submittedAt.length,
  author,
  state,
  body: "",
  commitId: null,
  submittedAt,
});

describe("parsePullRef", () => {
  it("reads owner/repo#number", () => {
    expect(parsePullRef("Conditoris/claims#88")).toEqual({
      owner: "Conditoris",
      name: "claims",
      number: 88,
    });
  });

  it("refuses anything else", () => {
    expect(parsePullRef("claims#88")).toBeNull();
    expect(parsePullRef("Conditoris/claims#0")).toBeNull();
    expect(parsePullRef("Conditoris/claims")).toBeNull();
  });
});

describe("pullKeyOf", () => {
  it("splits the repository", () => {
    expect(pullKeyOf({ repo: "a/b", number: 4 })).toEqual({ owner: "a", name: "b", number: 4 });
    expect(pullKeyOf({ repo: "a/b/c", number: 4 })).toBeNull();
  });
});

describe("pullState", () => {
  it("puts merged and closed before draft and approval", () => {
    expect(pullState({ state: "merged", draft: true, approved: true }).label).toBe("Merged");
    expect(pullState({ state: "closed", draft: false, approved: true }).label).toBe("Closed");
    expect(pullState({ state: "open", draft: true, approved: true }).label).toBe("Draft");
    expect(pullState({ state: "open", draft: false, approved: true }).label).toBe("Approved");
    expect(pullState({ state: "open", draft: false, approved: false }).label).toBe("In review");
  });
});

describe("toSubmission", () => {
  it("trims text and sends ranges and suggestions only when set", () => {
    const submission = toSubmission("request_changes", "a".repeat(40), " Needs work ", [
      draft(),
      draft({ id: "d2", startLine: 10, line: 12, suggestion: "lock.withLock { }" }),
    ]);
    expect(submission).toEqual({
      event: "request_changes",
      commitId: "a".repeat(40),
      body: "Needs work",
      comments: [
        { path: "src/Claims.kt", line: 12, side: "RIGHT", body: "Use the region's own lock" },
        {
          path: "src/Claims.kt",
          line: 12,
          side: "RIGHT",
          body: "Use the region's own lock",
          startLine: 10,
          suggestion: "lock.withLock { }",
        },
      ],
    });
  });
});

describe("outdatedBlocker", () => {
  it("stops a review with comments from an older head", () => {
    const head = "a".repeat(40);
    expect(outdatedBlocker([draft()], head)).toBeNull();
    expect(outdatedBlocker([draft({ commitId: "b".repeat(40) })], head)).toContain(
      "1 comment was written on an older commit",
    );
    expect(outdatedBlocker([draft({ commitId: null }), draft({ commitId: null })], head)).toContain(
      "2 comments were",
    );
  });
});

describe("submissionBlocker", () => {
  it("lets an approval go out empty, and asks the others for something to say", () => {
    expect(submissionBlocker("approve", "", [])).toBeNull();
    expect(submissionBlocker("comment", "", [])).not.toBeNull();
    expect(submissionBlocker("request_changes", " ", [])).not.toBeNull();
    expect(submissionBlocker("comment", "", [draft()])).toBeNull();
    expect(submissionBlocker("request_changes", "Fix the lock", [])).toBeNull();
  });
});

describe("newSideText", () => {
  const file = {
    hunks: [{ additionStart: 10, additionCount: 3, additionLineIndex: 0 }],
    additionLines: ["val a = 1\n", "val b = 2\n", "val c = 3\n"],
  } as unknown as FileDiffMetadata;

  it("returns the new lines of a range inside a hunk", () => {
    expect(newSideText(file, 10, 11)).toBe("val a = 1\nval b = 2");
  });

  it("returns null for a range that leaves the diff", () => {
    expect(newSideText(file, 12, 13)).toBeNull();
  });
});

describe("threadsByPath", () => {
  it("groups by file with open threads first and counts them", () => {
    const groups = threadsByPath([
      thread({ rootCommentId: 1, path: "b.kt", resolved: true }),
      thread({ rootCommentId: 2, path: "b.kt" }),
      thread({ rootCommentId: 3, path: "a.kt" }),
    ]);
    expect(groups.map((group) => [group.path, group.open])).toEqual([
      ["a.kt", 1],
      ["b.kt", 1],
    ]);
    expect(groups[1]!.threads.map((entry) => entry.rootCommentId)).toEqual([2, 1]);
  });
});

describe("latestVerdicts", () => {
  it("keeps a reviewer's verdict over a later comment, and a later verdict over an earlier one", () => {
    const verdicts = latestVerdicts([
      review("ana", "APPROVED", "2026-12-09T10:00:00Z"),
      review("ana", "COMMENTED", "2026-12-09T11:00:00Z"),
      review("ben", "APPROVED", "2026-12-09T09:00:00Z"),
      review("ben", "CHANGES_REQUESTED", "2026-12-09T12:00:00Z"),
    ]);
    expect(verdicts.map((verdict) => [verdict.author, verdict.state])).toEqual([
      ["ben", "CHANGES_REQUESTED"],
      ["ana", "APPROVED"],
    ]);
  });
});

describe("gitHubRepoOfRemote", () => {
  it("reads GitHub remotes and ignores other hosts", () => {
    expect(gitHubRepoOfRemote("git@github.com:Conditoris/Claims.git")).toBe("conditoris/claims");
    expect(gitHubRepoOfRemote("https://github.com/Conditoris/claims")).toBe("conditoris/claims");
    expect(gitHubRepoOfRemote("https://gitlab.com/Conditoris/claims")).toBeNull();
    expect(gitHubRepoOfRemote(undefined)).toBeNull();
  });
});

describe("saved drafts", () => {
  it("round-trip a review as the member typed it", () => {
    const saved = {
      event: "request_changes",
      body: "  Nearly ",
      comments: [
        {
          path: "src/A.kt",
          line: 4,
          side: "LEFT",
          body: " why? ",
          startLine: 2,
          commitId: "abc1234",
        },
        {
          path: "src/B.kt",
          line: 9,
          side: "RIGHT",
          body: "",
          suggestion: "val b = 1",
          commitId: null,
        },
      ],
    };
    const review = fromSavedDraft(saved);
    expect(review.event).toBe("request_changes");
    expect(review.drafts.map((draft) => draft.startLine)).toEqual([2, null]);
    expect(toDraftRequest(review)).toEqual(saved);
  });

  it("start from a comment when nothing or an unknown event is saved", () => {
    expect(fromSavedDraft({ body: "", comments: [] })).toEqual(EMPTY_REVIEW);
    expect(fromSavedDraft({ event: "merge", body: "", comments: [] }).event).toBe("comment");
    expect(isEmptyReview(EMPTY_REVIEW)).toBe(true);
    expect(isEmptyReview({ ...EMPTY_REVIEW, event: "approve" })).toBe(false);
  });
});

describe("unifiedPatchOf", () => {
  it("joins GitHub's file hunks into a diff the patch parser splits back into files", () => {
    const patch = unifiedPatchOf([
      { path: "src/Claims.kt", status: "modified", patch: "@@ -1,2 +1,2 @@\n keep\n-old\n+new" },
      { path: "src/New.kt", status: "added", patch: "@@ -0,0 +1 @@\n+fresh\n" },
      {
        path: "src/Moved.kt",
        previousPath: "src/Old.kt",
        status: "renamed",
        patch: "@@ -1 +1 @@\n-a\n+b",
      },
      { path: "art/map.png", status: "added", patch: null },
    ]);
    const parsed = getRenderablePatch(patch, "test");
    const files = parsed?.kind === "files" ? parsed.files : [];
    expect(files.map((file) => file.name)).toEqual(["src/Claims.kt", "src/New.kt", "src/Moved.kt"]);
    expect(files[2]?.prevName).toBe("src/Old.kt");
    expect([files[1]?.type, files[2]?.type]).toEqual(["new", "rename-changed"]);
    expect(files.map((file) => file.hunks.length)).toEqual([1, 1, 1]);
  });
});
