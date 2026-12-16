import type { ChangeKind } from "@conditoris/client/worktree";
import type { FileDiffMetadata } from "@pierre/diffs";

import type { DraftComment } from "./reviewModel";
import type { FileEntry } from "./ReviewFiles";

const KIND: Record<FileDiffMetadata["type"], ChangeKind> = {
  change: "M",
  "rename-changed": "A",
  "rename-pure": "A",
  new: "A",
  deleted: "D",
};

/**
 * The pull request's changes in the IDE tree's terms, by path at the head. Like the IDE, a rename
 * counts as added at its new path. A file GitHub sent no hunks for counts as modified.
 */
export function changesOf(entries: ReadonlyArray<FileEntry>): ReadonlyMap<string, ChangeKind> {
  const changes = new Map<string, ChangeKind>();
  for (const entry of entries) {
    if (entry.file !== null) changes.set(entry.path, KIND[entry.file.type]);
    else if (entry.withoutPatch) changes.set(entry.path, "M");
  }
  return changes;
}

const splitLines = (contents: string) => (contents === "" ? [] : contents.split(/(?<=\n)/));

/**
 * The file before the pull request, rebuilt from the head file and the patch's hunks. GitHub's
 * hunks hold every old line they touch and nothing else differs, so no base file is read and the
 * old side matches the merge base the patch was made from.
 */
export function oldContentsOf(file: FileDiffMetadata, newContents: string): string {
  const newLines = splitLines(newContents);
  const old: string[] = [];
  let next = 0;
  for (const hunk of file.hunks) {
    // `+N,0` inserts nothing and names the line before the change, not the first changed line.
    const before = hunk.additionCount === 0 ? hunk.additionStart : hunk.additionStart - 1;
    if (before < next || before + hunk.additionCount > newLines.length) {
      throw new Error("The file at this commit doesn't match its diff.");
    }
    old.push(...newLines.slice(next, before));
    old.push(
      ...file.deletionLines.slice(
        hunk.deletionLineIndex,
        hunk.deletionLineIndex + hunk.deletionCount,
      ),
    );
    next = before + hunk.additionCount;
  }
  old.push(...newLines.slice(next));
  return old.join("");
}

/**
 * Whether GitHub takes a comment on lines `start` to `end` of one side. It takes them only on
 * lines its diff shows, the changes and a few lines around them, and all within one hunk.
 */
export function canCommentOn(
  file: FileDiffMetadata,
  side: DraftComment["side"],
  start: number,
  end: number,
): boolean {
  return file.hunks.some((hunk) => {
    const first = side === "RIGHT" ? hunk.additionStart : hunk.deletionStart;
    const count = side === "RIGHT" ? hunk.additionCount : hunk.deletionCount;
    return start >= first && end < first + count;
  });
}
