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
}) {
  const draft = useCorrectionDraft(input.sessionId);
  const placements = usePlacements(input.folder, input.sessionId, draft.files);
  const placedFile = (path: string): PlacedFileView | undefined =>
    placements.kind === "loaded" ? placements.files.get(path) : undefined;
  const placementsOf = (path: string) => placedFile(path)?.corrections ?? [];

  const anchorFor = async (path: string, text: string): Promise<FileAnchor> => {
    const repo = repoOf(input.worktree, path);
    return {
      repo: repo?.gitHubName ?? repo?.path ?? "",
      path,
      commit: repo?.head ?? null,
      contentHash: await contentHashOf(text),
      clean: !input.changes.has(path),
    };
  };

  const keepOriginals = (
    files: ReadonlyArray<DraftFile>,
    add: Parameters<typeof correctionsApi.keepOriginals>[0]["add"],
  ) =>
    input.sessionId === null
      ? Promise.resolve()
      : correctionsApi.keepOriginals({ sessionId: input.sessionId, keep: allIds(files), add });

  /** @returns why the original code could not be kept here, or null */
  const write = async (
    path: string,
    text: string,
    range: LineRange,
    change: CorrectionChange,
  ): Promise<string | null> => {
    const anchor = await anchorFor(path, text);
    const id = randomUUID();
    const next = putCorrection(draft.files, anchor, placementsOf(path), {
      id,
      ...range,
      ...change,
    });
    draft.update(next);
    const original = originalAt(linesOf(text), range.startLine, range.endLine);
    return keepOriginals(next, [{ id, ...original }]).then(
      () => null,
      (cause: unknown) => messageOf(cause),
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
    const next = placeByHand(draft.files, anchor, placementsOf(path), id, range);
    draft.update(next);
    const original = originalAt(linesOf(text), range.startLine, range.endLine);
    void keepOriginals(next, [{ id, ...original }]).catch(() => undefined);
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
  };
}
export type Corrections = ReturnType<typeof useCorrections>;
