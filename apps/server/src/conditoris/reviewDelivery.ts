import { type BackendClientOptions, failureOf, sendToBackend } from "@conditoris/client/client";
import {
  CorrectionDraftView,
  REVIEW_MESSAGE_PREFIX,
  type ReviewDeliveryView,
  type ReviewItem,
  reviewPrompt,
} from "@conditoris/client/corrections";
import { CommandId, MessageId, type ProjectId, type ThreadId } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import type * as ThreadManagementService from "../orchestration-v2/ThreadManagementService.ts";
import { placeFile, type ReviewCache } from "./reviewOriginals.ts";

const decodeDraft = Schema.decodeUnknownOption(CorrectionDraftView);

const reviewPath = (sessionId: string) => `/v1/sessions/${encodeURIComponent(sessionId)}/review`;

/**
 * Delivers a submitted review to the session's thread on this machine: reads the draft, places
 * each correction in the worktree here, sends one prompt, then deletes the draft on the backend.
 * The command id is the submission's, so a review sent again after a reconnect starts no work.
 */
export const makeReviewDelivery = (deps: {
  readonly cache: ReviewCache | null;
  readonly threadIn: (
    view: ReviewDeliveryView,
  ) => Effect.Effect<{ readonly id: ThreadId; readonly projectId: ProjectId } | null>;
  readonly threads: ThreadManagementService.ThreadManagementService["Service"];
}) =>
  Effect.fn("Codeitoris.ReviewDelivery.deliver")(function* (
    backend: BackendClientOptions,
    view: ReviewDeliveryView,
  ) {
    const response = yield* sendToBackend(backend, reviewPath(view.sessionId));
    const body: unknown = yield* Effect.promise(() => response.json().catch(() => undefined));
    if (!response.ok) {
      yield* Effect.logWarning("Codeitoris could not read a submitted review.", {
        cause: failureOf(backend, response, body).message,
      });
      return;
    }
    const draft = Option.getOrNull(decodeDraft(body));
    // Delivered already, or withdrawn and changed since this event was sent.
    if (draft === null || draft.submissionId !== view.submissionId) return;
    const thread = yield* deps.threadIn(view);
    if (thread === null) {
      yield* Effect.logWarning("No thread on this machine matches a submitted review.", {
        sessionId: view.sessionId,
      });
      return;
    }
    // Once claimed, the author can no longer take the review back while it is being sent.
    const claimed = yield* sendToBackend(
      backend,
      `${reviewPath(view.sessionId)}/claim?submission=${encodeURIComponent(view.submissionId)}`,
      { method: "POST" },
    );
    if (claimed.status === 409) return;
    if (!claimed.ok) {
      yield* Effect.logWarning("Codeitoris could not pick up a submitted review.", {
        status: claimed.status,
      });
      return;
    }
    const cached = deps.cache === null ? new Map() : yield* deps.cache.originals(view.sessionId);
    const placed = yield* Effect.forEach(draft.files, (file) =>
      placeFile(view.workingDirectory, file, cached),
    );
    const items: ReviewItem[] = draft.files.flatMap((file, index) =>
      file.corrections.map((correction) => {
        const found = placed[index]!.corrections.find((entry) => entry.id === correction.id);
        return {
          path: file.path,
          correction,
          placement: found ?? {
            status: "unplaced" as const,
            startLine: correction.startLine,
            endLine: correction.endLine,
            original: null,
          },
        };
      }),
    );
    const id = `${REVIEW_MESSAGE_PREFIX}${view.submissionId}`;
    yield* deps.threads.sendToThread({
      projectId: thread.projectId,
      commandId: CommandId.make(id),
      threadId: thread.id,
      messageId: MessageId.make(id),
      text: reviewPrompt(items),
      attachments: [],
      mode: "queue",
      createdBy: "user",
      creationSource: "server",
    });
    const deleted = yield* sendToBackend(
      backend,
      `${reviewPath(view.sessionId)}?submission=${encodeURIComponent(view.submissionId)}`,
      { method: "DELETE" },
    );
    // 409: the person started a new draft after this one went out, so it and its originals stay.
    if (deleted.status === 409) return;
    if (!deleted.ok) {
      yield* Effect.logWarning("Codeitoris delivered a review but could not clear its draft.", {
        status: deleted.status,
      });
      return;
    }
    if (deps.cache !== null) yield* deps.cache.forget(view.sessionId);
  });
