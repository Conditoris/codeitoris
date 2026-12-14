/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { PipelineView } from "@conditoris/client/pipeline";
import type { ReactNode } from "react";

import { Button } from "~/components/ui/button";

import { useNow } from "../board/useNow";
import { useViewer } from "../deploy/pendingActionsStore";
import { HotfixButton } from "../hotfix/HotfixButton";
import { AgentMessage } from "./AgentMessage";
import { BundleList } from "./BundleList";
import { groupLine, groupTitle, type MoveGroup, windowPhase } from "./moves/moveModel";
import {
  adviceLine,
  bundleNames,
  type MoveTarget,
  movableNetworks,
  ORIGIN,
  type Picked,
  pickedBundles,
} from "./pipelineModel";
import { useDeployChat } from "./useDeployChat";

function Column({ title, children }: { readonly title: string; readonly children: ReactNode }) {
  return (
    <section
      aria-label={title}
      className="flex min-w-0 flex-[1_1_16rem] flex-col items-start gap-2.5"
    >
      <h3 className="font-semibold text-sm">{title}</h3>
      {children}
    </section>
  );
}

const ACTION: Record<MoveTarget, string> = {
  staging: "Promote to staging",
  production: "Deploy to production",
};

/** The picked changes on their way to one stage, with the button that opens the review. */
function Going({
  view,
  picked,
  to,
  onReview,
}: {
  readonly view: PipelineView;
  readonly picked: Picked;
  readonly to: MoveTarget;
  readonly onReview: (to: MoveTarget) => void;
}) {
  const bundles = pickedBundles(view, picked, ORIGIN[to]);
  if (bundles.length === 0) return null;
  const reach = view.networks
    .map((network) => network.slug)
    .filter((slug) => bundles.some((one) => movableNetworks(one, view.networks).includes(slug)));
  return (
    <Column title={`Going to ${to}`}>
      <BundleList bundles={bundles} networks={view.networks} to={reach} />
      <Button
        variant={to === "staging" ? "default" : "outline"}
        className="mt-auto"
        onClick={() => onReview(to)}
      >
        {ACTION[to]}
      </Button>
    </Column>
  );
}

function Running({
  view,
  groups,
  onShow,
}: {
  readonly view: PipelineView;
  readonly groups: ReadonlyArray<MoveGroup>;
  readonly onShow: (ids: ReadonlyArray<string>) => void;
}) {
  const now = useNow();
  const viewer = useViewer();
  if (groups.length === 0) return null;
  return (
    <Column title="Running now">
      <ul className="flex w-full flex-col gap-3 text-sm">
        {groups.map((group) => {
          const title = groupTitle(group, view);
          const needsViewer = ["approve", "watch"].includes(windowPhase(group.moves, viewer, now));
          return (
            <li key={group.ids.join(",")} className="flex flex-col items-start gap-1.5">
              <span className="flex flex-col">
                <span className="font-medium">{title}</span>
                <span className="text-muted-foreground text-xs">
                  {groupLine(group, viewer, now)}
                </span>
              </span>
              <Button
                size="sm"
                variant="outline"
                aria-label={`${needsViewer ? "Review" : "Show progress of"} ${title}`}
                onClick={() => onShow(group.ids)}
              >
                {needsViewer ? "Review" : "Show progress"}
              </Button>
            </li>
          );
        })}
      </ul>
    </Column>
  );
}

const pickedContext = (view: PipelineView, picked: Picked): string | null => {
  const lines = (["staging", "production"] as const).flatMap((to) => {
    const bundles = pickedBundles(view, picked, ORIGIN[to]);
    return bundles.length === 0
      ? []
      : [
          `${bundleNames(
            view,
            bundles.map(({ id }) => id),
          )} to ${to}`,
        ];
  });
  return lines.length === 0 ? null : `On the State page I picked ${lines.join(", and ")}.`;
};

/**
 * Everything a person can do with the tables: ask the deploy agent, start a hotfix, send what they
 * picked to the next stage, and get back to a move that is under way. A member without `deploy`
 * sees only the moves.
 */
export function DeployAgentPanel({
  view,
  picked,
  groups,
  onReview,
  onShow,
}: {
  readonly view: PipelineView;
  readonly picked: Picked;
  readonly groups: ReadonlyArray<MoveGroup>;
  readonly onReview: (to: MoveTarget) => void;
  readonly onShow: (ids: ReadonlyArray<string>) => void;
}) {
  const sendToAgent = useDeployChat();
  const deployable = view.networks.filter((network) => network.canDeploy).map(({ slug }) => slug);
  if (deployable.length === 0 && groups.length === 0) return null;
  return (
    <section
      aria-label="Deploy agent"
      className="flex flex-wrap gap-x-9 gap-y-5 border-t bg-card px-5 py-4 sm:px-6 lg:sticky lg:bottom-0"
    >
      {deployable.length === 0 ? null : (
        <>
          <div className="flex min-w-0 flex-[1.3_1_20rem] flex-col gap-2.5">
            <h2 className="font-semibold text-sm">Deploy agent</h2>
            {view.pullRequestsConnected ? (
              <p className="text-pretty text-muted-foreground text-sm">
                {adviceLine(view, picked)}
              </p>
            ) : null}
            <div className="mt-auto flex items-start gap-2">
              <AgentMessage
                placeholder="Ask, or tell it what to deploy"
                send={(message) => sendToAgent(message, deployable, pickedContext(view, picked))}
              />
              <HotfixButton />
            </div>
          </div>
          <Going view={view} picked={picked} to="staging" onReview={onReview} />
          <Going view={view} picked={picked} to="production" onReview={onReview} />
        </>
      )}
      <Running view={view} groups={groups} onShow={onShow} />
    </section>
  );
}
