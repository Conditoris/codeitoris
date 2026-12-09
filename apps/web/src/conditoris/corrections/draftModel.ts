import type { Correction, DraftFile, PlacementView } from "@conditoris/client/corrections";

import type { ReviewCommentRequest, ReviewSubmission } from "../review/githubSchemas";

/** What the page knows about a file when a correction is written on it. */
export interface FileAnchor {
  readonly repo: string;
  readonly path: string;
  readonly commit: string | null;
  readonly contentHash: string;
  readonly clean: boolean;
}

export const countCorrections = (files: ReadonlyArray<DraftFile>) =>
  files.reduce((sum, file) => sum + file.corrections.length, 0);

/**
 * Moves a file's corrections onto its current content, so a new correction and the old ones share
 * one anchor. A placed or moved correction takes its new lines; an unplaced one keeps its old ones.
 */
function rebased(
  file: DraftFile,
  anchor: FileAnchor,
  placements: ReadonlyArray<PlacementView>,
): DraftFile {
  if (file.contentHash === anchor.contentHash) return file;
  const byId = new Map(placements.map((placement) => [placement.id, placement]));
  return {
    ...anchor,
    corrections: file.corrections.map((correction) => {
      const placed = byId.get(correction.id);
      return placed === undefined || placed.status === "unplaced"
        ? correction
        : { ...correction, startLine: placed.startLine, endLine: placed.endLine };
    }),
  };
}

/** Adds `correction`, or replaces the one with its id, on the file `anchor` names. */
export function putCorrection(
  files: ReadonlyArray<DraftFile>,
  anchor: FileAnchor,
  placements: ReadonlyArray<PlacementView>,
  correction: Correction,
): ReadonlyArray<DraftFile> {
  const existing = files.find((file) => file.path === anchor.path);
  if (existing === undefined) return [...files, { ...anchor, corrections: [correction] }];
  const file = rebased(existing, anchor, placements);
  const others = file.corrections.filter((entry) => entry.id !== correction.id);
  const corrections = [...others, correction].toSorted((a, b) => a.startLine - b.startLine);
  return files.map((entry) => (entry === existing ? { ...file, corrections } : entry));
}

/** Changes a correction's text without moving it. */
export function editCorrection(
  files: ReadonlyArray<DraftFile>,
  path: string,
  id: string,
  change: Pick<Correction, "kind" | "note" | "mockup">,
): ReadonlyArray<DraftFile> {
  return files.map((file) =>
    file.path !== path
      ? file
      : {
          ...file,
          corrections: file.corrections.map((entry) =>
            entry.id === id ? { ...entry, ...change } : entry,
          ),
        },
  );
}

export function removeCorrection(
  files: ReadonlyArray<DraftFile>,
  path: string,
  id: string,
): ReadonlyArray<DraftFile> {
  return files
    .map((file) =>
      file.path !== path
        ? file
        : { ...file, corrections: file.corrections.filter((entry) => entry.id !== id) },
    )
    .filter((file) => file.corrections.length > 0);
}

/** A correction the author placed again by hand, on lines of the file as it is now. */
export function placeByHand(
  files: ReadonlyArray<DraftFile>,
  anchor: FileAnchor,
  placements: ReadonlyArray<PlacementView>,
  id: string,
  lines: { readonly startLine: number; readonly endLine: number },
): ReadonlyArray<DraftFile> {
  const file = files.find((entry) => entry.path === anchor.path);
  const correction = file?.corrections.find((entry) => entry.id === id);
  if (correction === undefined) return files;
  return putCorrection(files, anchor, placements, { ...correction, ...lines });
}

/** A correction is ready to send once it says something: a note, or code for a replacement. */
export const isWritten = (change: Pick<Correction, "kind" | "note" | "mockup">) =>
  change.note.trim() !== "" || (change.kind === "replace" && (change.mockup ?? "").trim() !== "");

const rangeText = (correction: Pick<Correction, "startLine" | "endLine">) =>
  correction.startLine === correction.endLine
    ? `line ${correction.startLine}`
    : `lines ${correction.startLine} to ${correction.endLine}`;

/** Where a correction stands for GitHub: on its lines in the pull request, or in the review body. */
export interface GitHubPlan {
  readonly submission: ReviewSubmission;
  /** Corrections that go into the body, with the reason, so the page can say so before sending. */
  readonly inBody: ReadonlyArray<{ readonly path: string; readonly reason: string }>;
}

/**
 * The corrections as one GitHub review on the session's pull request. A correction goes on its
 * lines only when its file was committed and pushed as the pull request's head; anything written
 * against uncommitted work, or in another repository, goes into the body with its file and lines.
 *
 * @param repoPath the file's path inside the pull request's repository, null when it is in another
 */
export function gitHubReview(
  files: ReadonlyArray<DraftFile>,
  headSha: string,
  repoPath: (file: DraftFile) => string | null,
): GitHubPlan {
  const comments: ReviewCommentRequest[] = [];
  const body: string[] = [];
  const inBody: Array<{ path: string; reason: string }> = [];
  for (const file of files) {
    const inRepo = repoPath(file);
    const reason =
      inRepo === null
        ? "it is in another repository"
        : file.commit !== headSha
          ? "the pull request's head is a different commit"
          : !file.clean
            ? "it was written on uncommitted changes"
            : null;
    for (const correction of file.corrections) {
      const note = correction.note.trim();
      if (reason === null && inRepo !== null) {
        comments.push({
          path: inRepo,
          line: correction.endLine,
          side: "RIGHT",
          body: note === "" && correction.kind === "delete" ? "Delete these lines." : note,
          ...(correction.startLine < correction.endLine ? { startLine: correction.startLine } : {}),
          ...(correction.kind === "replace" && correction.mockup !== null
            ? { suggestion: correction.mockup }
            : {}),
        });
        continue;
      }
      inBody.push({ path: file.path, reason: reason ?? "" });
      const code =
        correction.kind === "replace" && correction.mockup !== null
          ? `\n\n\`\`\`\n${correction.mockup.replace(/\n+$/, "")}\n\`\`\``
          : "";
      const action = correction.kind === "delete" ? "Delete" : "Change";
      body.push(`**${file.path}**, ${rangeText(correction)}: ${action}. ${note}${code}`.trim());
    }
  }
  return {
    submission: { event: "comment", commitId: headSha, body: body.join("\n\n"), comments },
    inBody,
  };
}
