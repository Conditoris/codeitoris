/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { ReactNode } from "react";

import { Button } from "~/components/ui/button";
import { Spinner } from "~/components/ui/spinner";
import type { DraftId } from "~/composerDraftStore";
import { useProjects } from "~/state/entities";

import { serverFolder, serverProjectFor } from "../serverProjects/serverProjectsModel";
import { useServerProjectSetup } from "../serverProjects/useServerProjectSetup";
import { routingChoices } from "./draftRouting";
import type { RoutingPhase } from "./routingStore";

function Line({
  children,
  tone = "muted",
}: {
  readonly children: ReactNode;
  readonly tone?: "muted" | "error";
}) {
  return (
    <p
      role={tone === "error" ? "alert" : undefined}
      className={
        tone === "error" ? "text-destructive-foreground text-xs" : "text-muted-foreground text-xs"
      }
    >
      {children}
    </p>
  );
}

function Row({ children }: { readonly children: ReactNode }) {
  return <div className="flex flex-wrap items-center gap-x-3 gap-y-2">{children}</div>;
}

function Cancel({ draftId }: { readonly draftId: DraftId }) {
  return (
    <Button size="xs" variant="ghost-muted" onClick={() => routingChoices.cancel(draftId)}>
      Cancel
    </Button>
  );
}

function SetupChoice({
  draftId,
  phase,
}: {
  readonly draftId: DraftId;
  readonly phase: Extract<RoutingPhase, { kind: "setup" }>;
}) {
  const setup = useServerProjectSetup();
  const projects = useProjects();
  const name = phase.server.displayName;
  const existing =
    setup === null ? null : serverProjectFor(phase.server, projects, setup.newProjectsRoot);
  const folder =
    existing?.workspaceRoot ??
    (setup === null ? null : serverFolder(setup.newProjectsRoot, phase.server));
  if (phase.step !== null) {
    return (
      <p className="flex items-center gap-2 text-muted-foreground text-xs">
        <Spinner className="size-3" />
        {phase.step}
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      <Line>
        {existing === null
          ? `${name} isn't on this machine yet.`
          : `${name} is missing repositories this needs.`}{" "}
        Codeitoris clones what's missing{folder === null ? "" : ` into ${folder}`} and reuses
        checkouts you already have.
      </Line>
      {phase.error === null ? null : <Line tone="error">{phase.error}</Line>}
      <Row>
        <Button
          size="xs"
          variant="secondary"
          autoFocus
          onClick={() => routingChoices.setUp(draftId)}
        >
          {phase.error === null ? `Set up ${name} and send` : "Try again"}
        </Button>
        <Cancel draftId={draftId} />
      </Row>
    </div>
  );
}

/**
 * What routing asks under the composer while a send waits: join a teammate's task or start one's
 * own, pick between two projects, or set a project up. Also says when it could not route.
 */
export function RouteChoice({
  draftId,
  phase,
}: {
  readonly draftId: DraftId;
  readonly phase: RoutingPhase;
}) {
  switch (phase.kind) {
    case "routing":
      return (
        <p className="flex items-center gap-2 text-muted-foreground text-xs">
          <Spinner className="size-3" />
          Finding where this goes
        </p>
      );
    case "offer-join": {
      const owner = phase.task.owner.name;
      return (
        <div className="flex flex-col gap-2">
          <Line>
            <span className="font-medium text-foreground">{phase.task.title}</span> is {owner}'s
            task. Joining lets {owner} know.
          </Line>
          <Row>
            <Button
              size="xs"
              variant="secondary"
              autoFocus
              onClick={() => routingChoices.goTo(draftId, phase.join)}
            >
              Join
            </Button>
            <Button
              size="xs"
              variant="ghost"
              onClick={() => routingChoices.goTo(draftId, phase.own)}
            >
              Start my own
            </Button>
            <Cancel draftId={draftId} />
          </Row>
        </div>
      );
    }
    case "choose": {
      const [first, second] = phase.candidates;
      return (
        <div className="flex flex-col gap-2">
          <Line>
            This could go in {first?.project.displayName} or {second?.project.displayName}.
          </Line>
          <Row>
            {phase.candidates.map((candidate, index) => (
              <Button
                key={candidate.project.slug}
                size="xs"
                variant="secondary"
                autoFocus={index === 0}
                onClick={() => routingChoices.chooseProject(draftId, candidate)}
              >
                {candidate.project.displayName}
              </Button>
            ))}
            <Cancel draftId={draftId} />
          </Row>
        </div>
      );
    }
    case "setup":
      return <SetupChoice draftId={draftId} phase={phase} />;
    case "ask":
      return <Line>{phase.message}</Line>;
    case "refused":
      return <Line>{phase.message}</Line>;
    case "failed":
      return <Line tone="error">{phase.message}</Line>;
  }
}
