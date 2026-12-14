/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { ConfirmRequest, PendingActionView } from "@conditoris/client/deploy";
import type { HotfixRequest, HotfixState, HotfixView } from "@conditoris/client/hotfix";
import type { MoveStep } from "@conditoris/client/pipeline";

import { CodeitorisApiError } from "../codeitorisApi";
import { SAMPLE_DATA_MARKER, SAMPLE_VIEWER_ID } from "../deploy/deployStub";
import type { HotfixApi } from "./hotfixApi";
import { canCancel, canRollBack, isOpen, MIN_SKIP_REASON } from "./hotfixModel";

/**
 * Sample hotfixes for a dev build started with `VITE_DEPLOY_SAMPLE=1`, shaped as the backend
 * answers. Each read moves a running hotfix one step on, so the window can be walked end to end.
 * Nothing here reaches a server.
 */

const at = (offsetMinutes: number) => new Date(Date.now() + offsetMinutes * 60_000).toISOString();
const SERVERS = ["Arena", "Forest", "Zones, 9 servers", "Spawn, 2 servers"];
const BRANCH = "hotfix/alpha-2026.12.09-1-1";

function refuse(status: number, detail: string): never {
  throw new CodeitorisApiError({ status, code: SAMPLE_DATA_MARKER, detail });
}

export function sampleAction(fields: Partial<PendingActionView> = {}): PendingActionView {
  return {
    id: "act-hotfix",
    kind: "hot-patch",
    network: "alpha",
    environment: "production",
    state: "pending",
    summary: "Send the hotfix for claims to the survival servers on Alpha",
    proposer: { memberId: "m-robin", memberName: "Robin" },
    parameters: { kind: "hot-patch", hotfix: "hf-1" },
    parameterHash: "hf1-7a2c",
    required: 1,
    waitingFor: 1,
    rules: [],
    confirmations: [],
    youConfirmed: false,
    viewerCanDeploy: true,
    asked: [],
    warnings: [],
    createdAt: at(-1),
    expiresAt: at(9),
    ...fields,
  };
}

const steps = (names: ReadonlyArray<string>, running: number): Array<MoveStep> =>
  names.map((name, index) => ({
    name,
    state: index < running ? "done" : index === running ? "running" : "waiting",
  }));

/** One sample hotfix in `state`, low risk unless `risky`. */
export function sampleHotfix(
  state: HotfixState,
  fields: Partial<HotfixView> & { readonly risky?: boolean } = {},
): HotfixView {
  const { risky = false, ...rest } = fields;
  const fixed = !["fixing", "building", "cancelled"].includes(state);
  return {
    id: "hf-1",
    network: "alpha",
    broken: "Players can still use claims during events",
    state,
    servers: "Survival servers on Alpha",
    branches: [{ repo: "acme/claims", branch: BRANCH, base: "4f1c2a9e0b7d" }],
    pulls: [
      {
        repo: "acme/claims",
        number: 46,
        title: "Block claims on event servers",
        url: "https://github.com/acme/claims/pull/46",
        author: "Sam",
        into: BRANCH,
        state: state === "fixing" ? "open" : "merged",
      },
    ],
    steps: [],
    back: [],
    startedBy: "Robin",
    createdAt: at(-20),
    ...(state === "live" || state === "deploying" ? { onProduction: true } : {}),
    ...(fixed
      ? {
          title: "Claims are blocked in events",
          risk: risky
            ? {
                level: "risky" as const,
                reasons: [
                  "Changes how claims are saved",
                  "Shared code runs on every server",
                  "9 files changed",
                ],
                confirmers: 2,
              }
            : {
                level: "low" as const,
                reasons: ["One line in one file", "Only touches Claims", "No saved data changes"],
                confirmers: 1,
              },
        }
      : {}),
    ...rest,
  };
}

/** Holds the sample hotfixes between calls. */
export function createStubHotfixApi(): HotfixApi {
  let hotfixes: Array<HotfixView> = [];
  let action: PendingActionView | null = null;
  const find = (id: string) =>
    hotfixes.find((hotfix) => hotfix.id === id) ?? refuse(404, `No hotfix ${id}.`);
  const save = (next: HotfixView) => {
    hotfixes = hotfixes.map((hotfix) => (hotfix.id === next.id ? next : hotfix));
    return next;
  };

  const advance = (hotfix: HotfixView): HotfixView => {
    const running = hotfix.steps.findIndex((step) => step.state === "running");
    switch (hotfix.state) {
      case "fixing":
        return { ...sampleHotfix("building", { id: hotfix.id, broken: hotfix.broken }) };
      case "building":
        return { ...sampleHotfix("ready", { id: hotfix.id, broken: hotfix.broken }) };
      case "checking":
        return running < hotfix.steps.length - 1 && running !== -1
          ? {
              ...hotfix,
              steps: steps(
                hotfix.steps.map((step) => step.name),
                running + 1,
              ),
            }
          : withApproval(hotfix);
      case "deploying":
        return running < hotfix.steps.length - 1 && running !== -1
          ? { ...hotfix, steps: steps(SERVERS, running + 1) }
          : {
              ...hotfix,
              state: "live",
              onProduction: true,
              steps: steps(SERVERS, hotfix.steps.length),
              back: [
                { ...hotfix.pulls[0]!, number: 47, into: "main", state: "merged" },
                { ...hotfix.pulls[0]!, number: 48, into: "dev", state: "open" },
              ],
            };
      default:
        return hotfix;
    }
  };

  const withApproval = (hotfix: HotfixView): HotfixView => {
    const required = hotfix.risk?.confirmers ?? 1;
    action = sampleAction({ id: `act-${hotfix.id}`, required, waitingFor: required });
    return { ...hotfix, state: "approval", steps: [], action };
  };

  const confirm = (id: string, request: ConfirmRequest): PendingActionView => {
    const found = action?.id === id ? action : refuse(404, `No pending action ${id}.`);
    if (request.parameterHash !== found.parameterHash) {
      refuse(
        409,
        "This action is not the one your screen shows. Look at it again before confirming.",
      );
    }
    if (request.typedEnvironment !== "production") {
      refuse(400, "Type `production` to confirm a production action.");
    }
    const confirmations = [
      ...found.confirmations,
      { memberId: SAMPLE_VIEWER_ID, memberName: "You", at: at(0) },
    ];
    const done = confirmations.length >= found.required;
    action = {
      ...found,
      confirmations,
      youConfirmed: true,
      waitingFor: Math.max(found.required - confirmations.length, 0),
      ...(done ? { state: "executed" as const } : {}),
    };
    const rolledBack = hotfixes.find((candidate) => id === `act-rollback-${candidate.id}`);
    if (done && rolledBack !== undefined) {
      save({ ...rolledBack, state: "rolled-back", onProduction: false });
    }
    const hotfix = hotfixes.find((candidate) => candidate.action?.id === id);
    if (hotfix !== undefined) {
      save(
        done && found.kind === "hot-patch"
          ? { ...hotfix, state: "deploying", onProduction: true, action, steps: steps(SERVERS, 0) }
          : { ...hotfix, action },
      );
    }
    return action;
  };

  return {
    hotfixes: async () => (hotfixes = hotfixes.map(advance)),
    hotfix: async (id) => save(advance(find(id))),
    start: async (request: HotfixRequest) => {
      if (hotfixes.some((hotfix) => hotfix.network === request.network && isOpen(hotfix))) {
        refuse(409, `A hotfix of ${request.network} is open already.`);
      }
      const hotfix = sampleHotfix(request.pull === undefined ? "fixing" : "building", {
        id: `hf-${hotfixes.length + 1}`,
        network: request.network,
        broken: request.broken,
        ...(request.thread === undefined ? {} : { thread: request.thread }),
      });
      hotfixes = [hotfix, ...hotfixes];
      return hotfix;
    },
    deploy: async (id, request) => {
      const hotfix = find(id);
      if (hotfix.state !== "ready" && hotfix.state !== "approval") {
        refuse(409, `The hotfix is ${hotfix.state}.`);
      }
      if (request.skipStaging !== undefined) {
        if (request.skipStaging.trim().length < MIN_SKIP_REASON) {
          refuse(400, `Write at least ${MIN_SKIP_REASON} characters on why it skips staging.`);
        }
        return save(withApproval({ ...hotfix, skipStaging: request.skipStaging }));
      }
      return save({
        ...hotfix,
        state: "checking",
        steps: steps(["Quick smoke test on staging"], 0),
      });
    },
    cancel: async (id) => {
      const hotfix = find(id);
      if (!canCancel(hotfix)) refuse(409, `The hotfix is ${hotfix.state}. Roll it back instead.`);
      return save({ ...hotfix, state: "cancelled", action: null });
    },
    rollBack: async (id) => {
      if (!canRollBack(find(id))) refuse(409, "No production server runs this hotfix.");
      action = sampleAction({
        id: `act-rollback-${id}`,
        kind: "rollback",
        summary: "Roll the survival servers on Alpha back to before the hotfix",
        parameterHash: `rollback-${id}`,
      });
      return action;
    },
    action: async (id) => (action?.id === id ? action : refuse(404, `No pending action ${id}.`)),
    confirm: async (id, request) => confirm(id, request),
  };
}

export const stubHotfixApi = createStubHotfixApi();
