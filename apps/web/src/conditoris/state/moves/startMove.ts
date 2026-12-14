import type { ConfirmRequest, PendingActionView } from "@conditoris/client/deploy";
import type { MovePlan, MoveRequest, MoveView } from "@conditoris/client/pipeline";

import { needsTypedEnvironment } from "../../deploy/deployModel";
import { messageOf } from "../../useBackendData";
import { isAsPlanned } from "./moveModel";

export interface MoveCalls {
  readonly start: (request: MoveRequest) => Promise<ReadonlyArray<MoveView>>;
  readonly schedule: (id: string, startAt: string) => Promise<PendingActionView>;
  readonly confirm: (id: string, request: ConfirmRequest) => Promise<PendingActionView>;
}

export interface Approval {
  /** Null to start once approved. */
  readonly startAt: string | null;
  readonly typedEnvironment: string;
}

export interface Started {
  readonly ids: ReadonlyArray<string>;
  /** Why some of the moves still wait for the person, or null when every one was approved. */
  readonly refusal: string | null;
}

const CHANGED =
  "It changed between the plan you read and the start, so nothing is approved yet. Check it again before you approve.";

const withNetwork = (moves: ReadonlyArray<{ network: string }>, network: string, line: string) =>
  moves.length > 1 ? `${network}: ${line}` : line;

/** Confirms one action with the hash the person was shown, after moving it to their time. */
export async function approveAction(
  action: PendingActionView,
  approval: Approval,
  calls: Pick<MoveCalls, "schedule" | "confirm">,
): Promise<string | null> {
  try {
    const target =
      approval.startAt === null ? action : await calls.schedule(action.id, approval.startAt);
    if (
      approval.startAt !== null &&
      (target.startAt == null || Date.parse(target.startAt) !== Date.parse(approval.startAt))
    ) {
      return CHANGED;
    }
    await calls.confirm(target.id, {
      parameterHash: target.parameterHash,
      ...(needsTypedEnvironment(target)
        ? { typedEnvironment: approval.typedEnvironment.trim() }
        : {}),
    });
    return null;
  } catch (error: unknown) {
    return messageOf(error);
  }
}

/**
 * Starts the moves, then gives the person's approval to each one that matches the plan they read.
 * A move that differs keeps waiting, so the window shows it again instead of approving it.
 * Throws only when nothing started.
 */
export async function startAndApprove(
  request: MoveRequest,
  plans: ReadonlyArray<MovePlan>,
  approval: Approval,
  calls: MoveCalls,
): Promise<Started> {
  const moves = await calls.start(request);
  const refusals: Array<string> = [];
  for (const move of moves) {
    const action = move.action ?? null;
    if (move.state !== "approval" || action === null || action.state !== "pending") continue;
    const plan = plans.find((candidate) => candidate.network === move.network);
    const refusal = isAsPlanned(move, action, plan)
      ? await approveAction(action, approval, calls)
      : CHANGED;
    if (refusal !== null) refusals.push(withNetwork(moves, move.network, refusal));
  }
  return {
    ids: moves.map((move) => move.id),
    refusal: refusals.length === 0 ? null : refusals.join(" "),
  };
}
