/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { PendingActionView } from "@conditoris/client/deploy";
import type {
  BundleView,
  ChangeKind,
  ChangeView,
  MovePlan,
  MoveRequest,
  MoveStep,
  MoveView,
  PipelineNetwork,
  PipelineView,
  Stage,
} from "@conditoris/client/pipeline";

import {
  at,
  createStubDeployApi,
  refuse,
  sam,
  SAMPLE_RELEASE_ID,
  sampleAction,
  stubDeployApi,
  type StubDeployApi,
  you,
} from "../deploy/deployStub";
import type { PipelineApi } from "./pipelineApi";

/**
 * Sample changes and moves for the State page in a dev build started with `VITE_DEPLOY_SAMPLE=1`.
 * A move's approval is a pending action of the deploy sample, so the inbox and the confirm screen
 * show it too. Nothing here reaches a server.
 */

const NORTH = "north";
const SOUTH = "south";
const STAGES: ReadonlyArray<Stage> = ["ready", "staging", "production"];

type SampleBundle = Omit<BundleView, "changes"> & {
  readonly steps: Readonly<Record<string, ReadonlyArray<MoveStep>>>;
};

const step = (name: string, players?: number, note?: string): MoveStep => ({
  name,
  state: "waiting",
  ...(players === undefined ? {} : { players }),
  ...(note === undefined ? {} : { note }),
});

const NORTH_SURVIVAL = [
  step("Lobby", 0),
  step("Survival, 4 servers", 38),
  step("Spawn, 2 servers", 15),
];
const PROXIES = step("Proxies, 3 servers", undefined, "One at a time, players moved off first");

const BUNDLES: ReadonlyArray<SampleBundle> = [
  {
    id: "acme/commons",
    name: "Commons",
    shared: true,
    servers: "Every server",
    networks: [NORTH, SOUTH],
    needs: [],
    notes: [],
    steps: {
      [NORTH]: [...NORTH_SURVIVAL, PROXIES],
      [SOUTH]: [step("South survival"), step("South proxy")],
    },
  },
  {
    id: "acme/relay",
    name: "Relay",
    shared: true,
    servers: "Proxies",
    networks: [NORTH, SOUTH],
    needs: ["acme/commons"],
    notes: [],
    steps: { [NORTH]: [PROXIES], [SOUTH]: [step("South proxy")] },
  },
  {
    id: "acme/claims",
    name: "Claims",
    shared: false,
    servers: "Survival servers",
    networks: [NORTH],
    needs: [],
    notes: [],
    steps: { [NORTH]: NORTH_SURVIVAL.slice(1) },
  },
  {
    id: "acme/server-setup",
    name: "Server setup",
    shared: false,
    servers: "8 server types",
    networks: [NORTH],
    needs: [],
    notes: ["Server setup needs its new startup variables set first."],
    steps: { [NORTH]: NORTH_SURVIVAL },
  },
  {
    id: "acme/spawn",
    name: "Spawn",
    shared: false,
    servers: "Spawn",
    networks: [NORTH],
    needs: [],
    notes: [],
    steps: { [NORTH]: [step("Spawn, 2 servers", 15)] },
  },
];

type Row = readonly [bundle: string, kind: ChangeKind, author: string, title: string];

const READY: ReadonlyArray<Row> = [
  ["acme/commons", "fix", "Robin", "Cooldowns carry over between servers"],
  ["acme/commons", "fix", "Kim", "Teleport errors name the server"],
  ["acme/commons", "feature", "Robin", "Seasonal reward calendars"],
  ["acme/commons", "fix", "Kim", "Address bans and mutes no longer get lost"],
  ["acme/commons", "feature", "Sam", "Silence alerts for one player"],
  ["acme/commons", "feature", "Robin", "Feature flags per group"],
  ["acme/relay", "feature", "Sam", "Proxies move players off before a restart"],
  ["acme/server-setup", "chore", "Sam", "Secrets move to startup variables"],
];
const STAGED: ReadonlyArray<Row> = [
  ["acme/claims", "fix", "Robin", "Claims are blocked in events"],
  ["acme/claims", "feature", "Kim", "Claim borders show on the map"],
];
const LIVE: ReadonlyArray<Row> = [
  ["acme/spawn", "feature", "Robin", "Seasonal spawn"],
  ["acme/spawn", "fix", "Robin", "Shopkeeper skin fixed"],
  ["acme/spawn", "chore", "Kim", "Recording turned off in the lobby"],
];

const bundleOf = (id: string) => BUNDLES.find((bundle) => bundle.id === id)!;

interface Placed {
  readonly change: Omit<ChangeView, "networks">;
  readonly stages: Record<string, Stage>;
}

function placed(rows: ReadonlyArray<Row>, stage: Stage, from: number): Array<Placed> {
  return rows.map(([id, kind, author, title], index) => {
    const bundle = bundleOf(id);
    const number = from + index;
    return {
      change: {
        id: `${id}#${number}`,
        title,
        kind,
        bundle: id,
        repo: id,
        number,
        url: `https://github.com/${id}/pull/${number}`,
        author,
        mergedAt: at(-60 * (index + 1)),
        servers: bundle.servers,
      },
      stages: Object.fromEntries(bundle.networks.map((slug) => [slug, stage])),
    };
  });
}

interface SampleMove {
  readonly view: MoveView;
  readonly actionId: string;
  /** When the running step began. Null before the approval and while paused. */
  since: number | null;
  done: number;
  paused: boolean;
  finished: boolean;
  /** Set by stop or cancel: it ends with this line, as the backend's `attention`. */
  ended: string | null;
}

export interface SampleOptions {
  /** How long each step of a move takes. */
  readonly stepMs: number;
  /** When the second person approves after the first, or null for never. */
  readonly secondAfterMs: number | null;
  readonly networks: ReadonlyArray<PipelineNetwork>;
}

const NETWORKS: ReadonlyArray<PipelineNetwork> = [
  { slug: NORTH, displayName: "North", canDeploy: true },
  { slug: SOUTH, displayName: "South", canDeploy: true },
];

const STAGING_STEPS = [
  "Move the code to main",
  "Build the server images",
  "Restart the staging servers",
  "Run the smoke test",
];

const DEFAULTS: SampleOptions = { stepMs: 4_000, secondAfterMs: 20_000, networks: NETWORKS };

export function createStubPipelineApi(
  deploy: StubDeployApi = createStubDeployApi(),
  options: Partial<SampleOptions> = {},
): PipelineApi {
  const { stepMs, secondAfterMs, networks } = { ...DEFAULTS, ...options };
  const changes = [
    ...placed(READY, "ready", 40),
    ...placed(STAGED, "staging", 20),
    ...placed(LIVE, "production", 10),
  ];
  const moves: Array<SampleMove> = [];

  const planFor = (request: MoveRequest, network: string): MovePlan => {
    const bundles = request.bundles.filter((id) => bundleOf(id).networks.includes(network));
    const production = request.to === "production";
    const byName = new Map(
      bundles.flatMap((id) => bundleOf(id).steps[network] ?? []).map((one) => [one.name, one]),
    );
    const two = production && bundles.some((id) => bundleOf(id).servers === "Every server");
    const busy = moves.some(
      ({ view, finished, ended }) =>
        !finished &&
        ended === null &&
        view.network === network &&
        view.to === request.to &&
        view.state !== "cancelled",
    );
    return {
      network,
      bundles,
      steps: production ? [...byName.values()] : STAGING_STEPS.map((name) => step(name)),
      confirmers: {
        confirmers: two ? 2 : 1,
        rules: two
          ? [{ rule: "every-server", confirmers: 2, detail: "Commons runs on every server" }]
          : [],
      },
      blockers: busy ? [`Something else is on its way to ${request.to} already.`] : [],
      tips:
        production && network === NORTH
          ? ["Restart empty servers first, so a bad build shows up where nobody is playing."]
          : [],
      times: production
        ? [
            {
              label: "Now",
              note:
                network === NORTH
                  ? "53 players are online. They move to another server while theirs restarts."
                  : "Players move to another server while theirs restarts.",
              suggested: false,
            },
            ...(network === NORTH
              ? [
                  {
                    at: at(9 * 60),
                    label: "When it is quiet",
                    note: "Usually about 10 players then.",
                    suggested: true,
                  },
                ]
              : []),
          ]
        : [],
    };
  };

  const finish = (move: SampleMove) => {
    move.finished = true;
    for (const { change, stages } of changes) {
      if (!move.view.bundles.includes(change.bundle)) continue;
      const from = move.view.to === "staging" ? "ready" : "staging";
      if (stages[move.view.network] === from) stages[move.view.network] = move.view.to;
    }
    if (move.view.to === "production") deploy.release();
  };

  /** The stub has no clock of its own, so a move catches up whenever someone reads it. */
  const advance = (move: SampleMove) => {
    const action = deploy.peek(move.actionId);
    const first = action.confirmations[0];
    if (
      action.state === "pending" &&
      first !== undefined &&
      secondAfterMs !== null &&
      Date.now() - Date.parse(first.at) >= secondAfterMs
    ) {
      deploy.change(action.id, {
        confirmations: [...action.confirmations, { ...sam, at: at(0) }],
        waitingFor: 0,
        state: "executed",
      });
    }
    const started = deploy.peek(move.actionId).state === "executed";
    if (!started || move.finished || move.paused || move.ended !== null) return;
    move.since ??= Date.now();
    while (Date.now() - move.since >= stepMs && move.done < move.view.steps.length) {
      move.done += 1;
      move.since += stepMs;
    }
    if (move.done === move.view.steps.length) finish(move);
  };

  const stateOf = (move: SampleMove, action: PendingActionView): MoveView["state"] => {
    if (move.finished) return "done";
    if (move.ended !== null) return "cancelled";
    if (action.state === "executed") return move.paused ? "paused" : "running";
    if (action.state === "pending") return "approval";
    return action.state === "scheduled" || action.state === "watching" ? "scheduled" : "cancelled";
  };

  const viewOf = (move: SampleMove): MoveView => {
    advance(move);
    const action = deploy.peek(move.actionId);
    const state = stateOf(move, action);
    return {
      ...move.view,
      state,
      steps: move.view.steps.map((one, index) => ({
        ...one,
        state:
          index < move.done
            ? "done"
            : index === move.done && state === "running"
              ? "running"
              : "waiting",
      })),
      action,
      ...(state === "done" && move.view.to === "production" ? { release: SAMPLE_RELEASE_ID } : {}),
      ...(move.ended === null ? {} : { attention: move.ended }),
    };
  };

  const find = (id: string) =>
    moves.find(({ view }) => view.id === id) ?? refuse(404, `No move ${id}.`);

  const start = (request: MoveRequest, network: string, group: string): SampleMove => {
    const plan = planFor(request, network);
    const id = `move-${moves.length + 1}`;
    const names = plan.bundles.map((bundle) => bundleOf(bundle).name).join(", ");
    const two = plan.confirmers.confirmers === 2;
    const production = request.to === "production";
    const action = deploy.insert(
      sampleAction(`act-${id}`, {
        kind: production ? "deploy" : "promotion",
        network,
        environment: request.to,
        summary: production ? `Deploy ${names} to production` : `Promote ${names} to staging`,
        proposer: you,
        parameters: { bundles: plan.bundles, network },
        required: plan.confirmers.confirmers,
        waitingFor: plan.confirmers.confirmers,
        rules: plan.confirmers.rules,
        asked: two ? ["Sam", "Kim"] : [],
        createdAt: at(0),
        expiresAt: at(10),
      }),
    );
    const move: SampleMove = {
      view: {
        id,
        group,
        to: request.to,
        network,
        bundles: plan.bundles,
        state: "approval",
        steps: plan.steps,
        startedBy: you.memberName,
        createdAt: at(0),
      },
      actionId: action.id,
      since: null,
      done: 0,
      paused: false,
      finished: false,
      ended: null,
    };
    moves.unshift(move);
    return move;
  };

  const stageView = (stage: Stage): PipelineView["stages"][number] => {
    const here = changes.flatMap(({ change, stages }) => {
      const reached = Object.keys(stages).filter((slug) => stages[slug] === stage);
      return reached.length === 0 ? [] : [{ ...change, networks: reached }];
    });
    return {
      stage,
      changes: here,
      bundles: BUNDLES.flatMap(({ steps: _steps, ...bundle }) => {
        const own = here.filter((change) => change.bundle === bundle.id);
        if (own.length === 0) return [];
        const reached = bundle.networks.filter((slug) =>
          own.some((change) => change.networks.includes(slug)),
        );
        return [{ ...bundle, changes: own.length, networks: reached }];
      }),
    };
  };

  return {
    pipeline: async () => {
      const views = moves.map(viewOf);
      return {
        builtAt: at(0),
        pullRequestsConnected: true,
        networks,
        stages: STAGES.map(stageView),
        moves: views,
        problems: [],
      };
    },
    plan: async (request) => request.networks.map((network) => planFor(request, network)),
    start: async (request) => {
      const blocked = request.networks.flatMap((network) => planFor(request, network).blockers);
      if (blocked.length > 0) refuse(409, blocked.join(" "));
      const group = `group-${moves.length + 1}`;
      return request.networks.map((network) => viewOf(start(request, network, group)));
    },
    move: async (id) => viewOf(find(id)),
    cancel: async (id, reason) => {
      const move = find(id);
      const state = viewOf(move).state;
      if (state !== "approval" && state !== "scheduled") {
        refuse(409, `The move is ${state}, so it can no longer be cancelled.`);
      }
      deploy.change(move.actionId, {
        state: "rejected",
        waitingFor: 0,
        asked: [],
        ...(reason === undefined ? {} : { outcome: reason }),
      });
      move.ended = `Cancelled by ${you.memberName}.`;
      return viewOf(move);
    },
    stop: async (id) => {
      const move = find(id);
      const state = viewOf(move).state;
      if (state !== "running" && state !== "paused") {
        refuse(409, `The move is ${state}, so there is nothing to stop.`);
      }
      const next = move.view.steps[move.done]?.name.toLowerCase() ?? "the end";
      move.ended = `Stopped by ${you.memberName} before ${next}.`;
      return viewOf(move);
    },
    pause: async (id) => {
      const move = find(id);
      if (viewOf(move).state !== "running") refuse(409, "This move is not running.");
      move.paused = true;
      move.since = null;
      return viewOf(move);
    },
    resume: async (id) => {
      const move = find(id);
      if (!move.paused) refuse(409, "This move is not paused.");
      move.paused = false;
      return viewOf(move);
    },
  };
}

export const stubPipelineApi = createStubPipelineApi(stubDeployApi);
