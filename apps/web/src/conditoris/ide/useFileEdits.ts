/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import { useAtomValue } from "@effect/atom-react";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import {
  isAtomCommandInterrupted,
  runAtomCommand,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId } from "@t3tools/contracts";

import {
  confirmProjectFileQueryData,
  getUnsavedProjectFileQueryData,
  optimisticFileAtom,
  setProjectFileQueryData,
} from "~/components/files/projectFilesQueryState";
import { toastManager } from "~/components/ui/toast";
import { m } from "~/i18n/messages";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { projectEnvironment } from "~/state/projects";

import { announceWorktreeWrite } from "./useWorktree";

/** Whether the file has edits that are not on disk yet. */
export function useUnsaved(environmentId: EnvironmentId, folder: string, path: string): boolean {
  const optimistic = useAtomValue(optimisticFileAtom(environmentId, folder, path));
  return optimistic != null && !optimistic.saved;
}

/**
 * Typing in an open file and saving it. Edits sit in the same unsaved copy the chat view's file
 * preview uses, so they survive closing the tab, and a save writes them through the server's
 * file write, which keeps the path inside the folder.
 */
export function useFileEdits(environmentId: EnvironmentId, folder: string, path: string) {
  const dirty = useUnsaved(environmentId, folder, path);

  const change = (text: string) => setProjectFileQueryData(environmentId, folder, path, text);

  const save = async () => {
    const contents = getUnsavedProjectFileQueryData(environmentId, folder, path)?.contents;
    if (contents === undefined) return;
    const result = await runAtomCommand(
      appAtomRegistry,
      projectEnvironment.writeFile,
      { environmentId, input: { cwd: folder, relativePath: path, contents } },
      { label: "Save file", reportFailure: false },
    );
    if (result._tag === "Failure") {
      if (isAtomCommandInterrupted(result)) return;
      toastManager.add({
        type: "error",
        title: "File not saved",
        description: thrownErrorMessage(squashAtomCommandFailure(result), m),
      });
      return;
    }
    confirmProjectFileQueryData(environmentId, folder, path, contents);
    announceWorktreeWrite();
  };

  return { dirty, change, save };
}
