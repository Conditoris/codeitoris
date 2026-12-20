import {
  contentHashOf,
  type CorrectionKind,
  type DraftFile,
  linesOf,
  originalAt,
  type PlacedFileView,
} from "@conditoris/client/corrections";
import type { ChangeKind, WorktreeView } from "@conditoris/client/worktree";

import { randomUUID } from "~/lib/utils";

import type { CodeMark, LineRange } from "../code/CodeView";
import { repoOf } from "../ide/worktreeModel";
import { messageOf } from "../useBackendData";
import { correctionsApi } from "./correctionsApi";
import {
  editCorrection,
  type FileAnchor,
  placeByHand,
  type PutRefusal,
  putCorrection,
  removeCorrection,
} from "./draftModel";
import { useCorrectionDraft } from "./useCorrectionDraft";
import { usePlacements } from "./usePlacements";

export interface CorrectionChange {
  readonly kind: CorrectionKind;
  readonly note: string;
  readonly mockup: string | null;
}

const REFUSALS: Record<PutRefusal, string> = {
  placing:
    "Still finding where this file's corrections sit after the agent's edits. Try again in a moment.",
  unplaced:
    "This file has a correction that lost its place. Place it on a selection or drop it under Send review first.",
};

export type WriteResult =
  | { readonly kind: "saved" }
  | { readonly kind: "savedWithoutOriginal"; readonly message: string }
  | { readonly kind: "refused"; readonly message: string };

const allIds = (files: ReadonlyArray<DraftFile>) =>
  files.flatMap((file) => file.corrections.map((correction) => correction.id));

/**
 * The session's corrections: the draft, where each sits in the files here, and the actions that
 * change it. Writing one keeps its original code in this machine's cache and sends only the note,
 * code and anchor to the backend.
 */
export function useCorrections(input: {
  readonly sessionId: string | null;
  readonly folder: string | null;
  readonly worktree: WorktreeView | null;
  readonly changes: ReadonlyMap<string, ChangeKind>;
  /**
   * Opens a backend session for a thread that has none, so it can take corrections. Resolves
   * with why it couldn't, or null. Null when there is nothing to open.
   */
  readonly connect?: (() => Promise<string | null>) | null;
}) {
  const draft = useCorrectionDraft(input.sessionId);
  const placements = usePlacements(input.folder, input.sessionId, draft.files);
  const placedFile = (path: string): PlacedFileView | undefined =>
    placements.kind === "loaded" ? placements.files.get(path) : undefined;
  const placementsOf = (path: string) => placedFile(path)?.corrections ?? [];
  // Null while placements load, so a file's corrections are never moved onto lines nobody checked.
  const checkedPlacementsOf = (path: string) =>
    placements.kind === "loaded" ? (placements.files.get(path)?.corrections ?? []) : null;

  const anchorFor = async (path: string, text: string): Promise<FileAnchor> => {
    const repo = repoOf(input.worktree, path);
    return {
      repo: repo?.gitHubName ?? repo?.path ?? "",
      path,
      commit: repo?.head ?? null,
      contentHash: await contentHashOf(text),
      // A capped change list can't tell an unchanged file from one past the cap.
      clean: repo !== null && !repo.changesOmitted && !input.changes.has(path),
    };
  };

  const keepOriginals = (
    files: ReadonlyArray<DraftFile>,
    add: Parameters<typeof correctionsApi.keepOriginals>[0]["add"],
  ) =>
    input.sessionId === null
      ? Promise.resolve()
      : correctionsApi.keepOriginals({ sessionId: input.sessionId, keep: allIds(files), add });

  const write = async (
    path: string,
    text: string,
    range: LineRange,
    change: CorrectionChange,
  ): Promise<WriteResult> => {
    const anchor = await anchorFor(path, text);
    const id = randomUUID();
    const next = putCorrection(draft.files, anchor, checkedPlacementsOf(path), {
      id,
      ...range,
      ...change,
    });
    if (typeof next === "string") return { kind: "refused", message: REFUSALS[next] };
    draft.update(next);
    const original = originalAt(linesOf(text), range.startLine, range.endLine);
    return keepOriginals(next, [{ id, ...original }]).then(
      () => ({ kind: "saved" }) as const,
      (cause: unknown) => ({ kind: "savedWithoutOriginal", message: messageOf(cause) }) as const,
    );
  };

  const edit = (path: string, id: string, change: CorrectionChange) =>
    draft.update(editCorrection(draft.files, path, id, change));

  const remove = (path: string, id: string) => {
    const next = removeCorrection(draft.files, path, id);
    draft.update(next);
    void keepOriginals(next, []).catch(() => undefined);
  };

  const placeAgain = async (path: string, text: string, id: string, range: LineRange) => {
    const anchor = await anchorFor(path, text);
    const next = placeByHand(draft.files, anchor, checkedPlacementsOf(path), id, range);
    if (typeof next === "string") return REFUSALS[next];
    draft.update(next);
    const original = originalAt(linesOf(text), range.startLine, range.endLine);
    void keepOriginals(next, [{ id, ...original }]).catch(() => undefined);
    return null;
  };

  /** The corrections of `path` that sit on lines here, for the viewer to draw. */
  const marksFor = (path: string): ReadonlyArray<CodeMark> => {
    const file = draft.files.find((entry) => entry.path === path);
    if (file === undefined) return [];
    const placed = new Map(placementsOf(path).map((entry) => [entry.id, entry]));
    return file.corrections.flatMap((correction) => {
      const at = placed.get(correction.id);
      if (at === undefined || at.status === "unplaced") return [];
      return [
        {
          id: correction.id,
          kind: correction.kind,
          startLine: at.startLine,
          endLine: at.endLine,
          moved: at.status === "moved",
          note: correction.note,
          mockup: correction.mockup,
        },
      ];
    });
  };

  return {
    ...draft,
    placements,
    placedFile,
    write,
    edit,
    remove,
    placeAgain,
    marksFor,
    connect: input.connect ?? null,
  };
}
export type Corrections = ReturnType<typeof useCorrections>;
