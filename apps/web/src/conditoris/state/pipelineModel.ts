/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type {
  BundleView,
  ChangeKind,
  ChangeView,
  MoveView,
  PipelineNetwork,
  PipelineView,
  Stage,
  StageView,
} from "@conditoris/client/pipeline";

export type ChangeColumn = "title" | "kind" | "servers" | "networks" | "author";

export interface ChangeSort {
  readonly column: ChangeColumn;
  readonly descending: boolean;
}

/** A stage that changes can leave, and so the stages with checkboxes. */
export type OpenStage = Exclude<Stage, "production">;

export type MoveTarget = MoveView["to"];

/** Ids of the picked bundles. A bundle can have changes in both stages, so each keeps its own. */
export type Picked = Readonly<Record<OpenStage, ReadonlyArray<string>>>;

export const NOTHING_PICKED: Picked = { ready: [], staging: [] };

export const TARGET: Record<OpenStage, MoveTarget> = { ready: "staging", staging: "production" };
export const ORIGIN: Record<MoveTarget, OpenStage> = { staging: "ready", production: "staging" };

const KIND_RANK: Record<ChangeKind, number> = { feature: 0, fix: 1, chore: 2 };

const EMPTY_STAGE = { changes: [], bundles: [] };

export const stageOf = (view: PipelineView, stage: Stage): Omit<StageView, "stage"> =>
  view.stages.find((candidate) => candidate.stage === stage) ?? EMPTY_STAGE;

export const countLabel = (count: number) => `${count} ${count === 1 ? "change" : "changes"}`;

const isAre = (items: ReadonlyArray<unknown>) => (items.length === 1 ? "is" : "are");

/** "Alpha", "Alpha and Beta" or "Alpha, Beta and Gamma". */
export function listOf(names: ReadonlyArray<string>): string {
  if (names.length < 2) return names.join("");
  return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

export const networkName = (networks: ReadonlyArray<PipelineNetwork>, slug: string) =>
  networks.find((network) => network.slug === slug)?.displayName ?? slug;

const networkNames = (networks: ReadonlyArray<PipelineNetwork>, slugs: ReadonlyArray<string>) =>
  listOf(slugs.map((slug) => networkName(networks, slug)));

/** A change's network cell. Every network together is "Both" or "All", to fit a narrow column. */
export function networkCell(
  networks: ReadonlyArray<PipelineNetwork>,
  reached: ReadonlyArray<string>,
): string {
  const everyOne = networks.length > 1 && networks.every(({ slug }) => reached.includes(slug));
  if (everyOne) return networks.length === 2 ? "Both" : "All";
  return networkNames(networks, reached);
}

const byText = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: "base" });

/** Sorted by one column. Changes that tie stay newest first, whichever way the column goes. */
export function sortChanges(
  changes: ReadonlyArray<ChangeView>,
  sort: ChangeSort,
  networks: ReadonlyArray<PipelineNetwork>,
): ReadonlyArray<ChangeView> {
  const compare = (a: ChangeView, b: ChangeView): number => {
    switch (sort.column) {
      case "title":
        return byText(a.title, b.title);
      case "kind":
        return KIND_RANK[a.kind] - KIND_RANK[b.kind];
      case "servers":
        return byText(a.servers, b.servers);
      case "networks":
        return byText(networkCell(networks, a.networks), networkCell(networks, b.networks));
      case "author":
        return byText(a.author, b.author);
    }
  };
  const direction = sort.descending ? -1 : 1;
  return changes.toSorted(
    (a, b) => compare(a, b) * direction || Date.parse(b.mergedAt) - Date.parse(a.mergedAt),
  );
}

export const nextSort = (sort: ChangeSort, column: ChangeColumn): ChangeSort => ({
  column,
  descending: sort.column === column ? !sort.descending : false,
});

/** The bundle's networks where the viewer may move it. */
export const movableNetworks = (
  bundle: Pick<BundleView, "networks">,
  networks: ReadonlyArray<PipelineNetwork>,
): ReadonlyArray<string> =>
  networks
    .filter((network) => network.canDeploy && bundle.networks.includes(network.slug))
    .map((network) => network.slug);

export function togglePick(picked: Picked, stage: OpenStage, bundle: string): Picked {
  const current = picked[stage];
  return {
    ...picked,
    [stage]: current.includes(bundle)
      ? current.filter((id) => id !== bundle)
      : [...current, bundle],
  };
}

/** The picked bundles still in the stage. One that moved on since drops out by itself. */
export const pickedBundles = (
  view: PipelineView,
  picked: Picked,
  stage: OpenStage,
): ReadonlyArray<BundleView> =>
  stageOf(view, stage).bundles.filter((bundle) => picked[stage].includes(bundle.id));

/** "Every server on Alpha and Beta". */
export const goesLine = (
  bundle: BundleView,
  networks: ReadonlyArray<PipelineNetwork>,
  to: ReadonlyArray<string>,
) => {
  const reached = bundle.networks.filter((slug) => to.includes(slug));
  return `${bundle.servers} on ${networkNames(networks, reached)}`;
};

/** A bundle's name in whatever stage it is in, or its repository's name once it has left them all. */
export function bundleName(view: PipelineView, id: string): string {
  for (const stage of view.stages) {
    const bundle = stage.bundles.find((candidate) => candidate.id === id);
    if (bundle !== undefined) return bundle.name;
  }
  return id.split("/").at(-1) ?? id;
}

export const bundleNames = (view: PipelineView, ids: ReadonlyArray<string>) =>
  listOf(ids.map((id) => bundleName(view, id)));

/** Bundles the picked ones need that would be left behind, one line for each. */
function missingNeeds(view: PipelineView, picked: Picked): ReadonlyArray<string> {
  const lines = new Set<string>();
  for (const stage of ["ready", "staging"] as const) {
    for (const bundle of pickedBundles(view, picked, stage)) {
      for (const need of bundle.needs) {
        const name = bundleName(view, need);
        const behind = (where: OpenStage) =>
          stageOf(view, where).bundles.some((candidate) => candidate.id === need) &&
          !picked[where].includes(need);
        if (behind(stage)) {
          lines.add(`${bundle.name} needs the new ${name}, so send ${name} too.`);
        } else if (stage === "staging" && behind("ready")) {
          lines.add(`${bundle.name} needs the new ${name}, which has to reach staging first.`);
        }
      }
    }
  }
  return [...lines];
}

/** The deploy agent's line under the tables: what the picked changes mean for each other. */
export function adviceLine(view: PipelineView, picked: Picked): string {
  const ready = pickedBundles(view, picked, "ready");
  const staged = pickedBundles(view, picked, "staging");
  if (ready.length === 0 && staged.length === 0) {
    return "Pick a change and I will show where it goes and what has to happen first.";
  }
  const together = ready.filter((bundle) => bundle.changes > 1);
  const lines: Array<string> = [];
  if (together.length === 1) {
    const [only] = together;
    lines.push(`${only!.name} ships as one build, so its ${only!.changes} changes go together.`);
  } else if (together.length > 1) {
    lines.push(
      `${listOf(together.map(({ name }) => name))} each ship as one build, so each one's changes go together.`,
    );
  }
  lines.push(...new Set([...ready, ...staged].flatMap((bundle) => bundle.notes)));
  lines.push(...missingNeeds(view, picked));
  if (ready.length === 0) {
    lines.push(
      `${listOf(staged.map(({ name }) => name))} ${isAre(staged)} on staging and can go to production.`,
    );
  }
  return lines.join(" ");
}
