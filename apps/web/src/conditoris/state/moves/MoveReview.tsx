/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { MovePlan, MoveRequest, PipelineView } from "@conditoris/client/pipeline";
import { useId, useState } from "react";

import { Button } from "~/components/ui/button";
import { Checkbox } from "~/components/ui/checkbox";
import {
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogTitle,
} from "~/components/ui/dialog";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import { Radio, RadioGroup } from "~/components/ui/radio-group";
import { Spinner } from "~/components/ui/spinner";

import { confirmCalls } from "../../deploy/confirmCalls";
import { LoadingRows } from "../../ConditorisPageShell";
import { messageOf, useBackendData } from "../../useBackendData";
import { AgentMessage } from "../AgentMessage";
import { BundleList } from "../BundleList";
import { pipelineApi } from "../pipelineApi";
import {
  bundleNames,
  listOf,
  type MoveTarget,
  movableNetworks,
  networkName,
  ORIGIN,
  stageOf,
} from "../pipelineModel";
import { useDeployChat } from "../useDeployChat";
import { REVIEW_TITLE, secondPersonLine, stepNote, timeChoices } from "./moveModel";
import { Heading, Refusal, StepList } from "./MoveParts";
import { startAndApprove } from "./startMove";

/** The plans come back with the request they answer, so an older answer is never taken for a newer one. */
const loadPlans = (key: string) =>
  pipelineApi.plan(JSON.parse(key) as MoveRequest).then((plans) => ({ key, plans }));

const INTRO: Record<MoveTarget, string> = {
  staging: "Players see none of this. It stops at the first step that fails.",
  production: "",
};

const NOW = "now";

/**
 * The window before a move starts: what moves, where to, the steps, and when. Its button starts the
 * move and approves it in one click.
 */
export function MoveReview({
  view,
  to,
  bundles: asked,
  onStarted,
  onClose,
}: {
  readonly view: PipelineView;
  readonly to: MoveTarget;
  readonly bundles: ReadonlyArray<string>;
  readonly onStarted: (ids: ReadonlyArray<string>, refusal: string | null) => void;
  readonly onClose: () => void;
}) {
  const ids = useId();
  const sendToAgent = useDeployChat();
  const all = stageOf(view, ORIGIN[to]).bundles.filter((bundle) => asked.includes(bundle.id));
  const candidates = view.networks.filter((network) =>
    all.some((bundle) => movableNetworks(bundle, view.networks).includes(network.slug)),
  );
  const [unticked, setUnticked] = useState<ReadonlyArray<string>>([]);
  const ticked = candidates.map(({ slug }) => slug).filter((slug) => !unticked.includes(slug));
  const bundles = all.filter((bundle) => bundle.networks.some((slug) => ticked.includes(slug)));
  const request: MoveRequest = { to, bundles: bundles.map(({ id }) => id), networks: ticked };
  const key = JSON.stringify(request);
  const { state, reload } = useBackendData(key, loadPlans);
  const plans: ReadonlyArray<MovePlan> | null =
    state.kind === "loaded" && state.data.key === key && state.staleBecause === null
      ? state.data.plans
      : null;
  const [when, setWhen] = useState(NOW);
  const [typed, setTyped] = useState("");
  const [starting, setStarting] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);

  const production = to === "production";
  const choices = plans === null ? [] : timeChoices(plans, view.networks);
  const choice = choices.find((one) => (one.at ?? NOW) === when) ?? choices[0] ?? null;
  const startAt = choice?.at ?? null;
  const blockers = plans?.flatMap((plan) =>
    plan.blockers.map((line) =>
      plans.length > 1 ? `${networkName(view.networks, plan.network)}: ${line}` : line,
    ),
  );
  const tips = [...new Set(plans?.flatMap((plan) => plan.tips) ?? [])];
  const required = Math.max(1, ...(plans ?? []).map((plan) => plan.confirmers.confirmers));
  const two =
    plans === null
      ? null
      : secondPersonLine({ required, rules: plans.flatMap((plan) => plan.confirmers.rules) });
  const label = !production
    ? "Promote to staging"
    : required >= 2
      ? startAt === null
        ? "Approve"
        : `Approve for ${choice!.label.toLowerCase()}`
      : startAt === null
        ? "Deploy now"
        : `Schedule for ${choice!.label.toLowerCase()}`;
  const ready =
    plans !== null &&
    bundles.length > 0 &&
    blockers!.length === 0 &&
    (!production || typed.trim() === "production");

  const go = async () => {
    if (!ready || starting) return;
    setStarting(true);
    setRefusal(null);
    const started = await startAndApprove(
      request,
      plans,
      { startAt, typedEnvironment: typed },
      { start: pipelineApi.start, ...confirmCalls },
    ).catch((error: unknown) => {
      setRefusal(messageOf(error));
      void reload();
      return null;
    });
    setStarting(false);
    if (started !== null) onStarted(started.ids, started.refusal);
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>{REVIEW_TITLE[to]}</DialogTitle>
        {INTRO[to] === "" ? null : <DialogDescription>{INTRO[to]}</DialogDescription>}
      </DialogHeader>
      <DialogPanel>
        <div className="flex flex-col gap-5">
          <BundleList bundles={bundles} networks={view.networks} to={ticked} />
          {candidates.length < 2 ? null : (
            <fieldset className="flex flex-wrap items-center gap-x-5 gap-y-1 text-sm">
              <legend className="float-start me-1 text-muted-foreground">
                {all.every((bundle) => bundle.shared) ? "Send shared code to" : "Send to"}
              </legend>
              {candidates.map((network) => (
                <Label key={network.slug} className="min-h-7">
                  <Checkbox
                    checked={ticked.includes(network.slug)}
                    onCheckedChange={(checked) => {
                      // At least one network stays ticked, or there is nothing to move.
                      if (!checked && ticked.length === 1) return;
                      setUnticked((current) =>
                        checked
                          ? current.filter((slug) => slug !== network.slug)
                          : [...current, network.slug],
                      );
                    }}
                  />
                  {network.displayName}
                </Label>
              ))}
            </fieldset>
          )}
          {state.kind === "failed" || (state.kind === "loaded" && state.staleBecause !== null) ? (
            <p role="alert" className="flex flex-wrap items-center gap-2 text-sm">
              <span className="text-destructive-foreground">
                Couldn't read the plan:{" "}
                {state.kind === "failed" ? state.message : state.staleBecause}
              </span>
              <Button size="xs" variant="outline" onClick={() => void reload()}>
                Try again
              </Button>
            </p>
          ) : plans === null ? (
            <LoadingRows />
          ) : (
            <>
              {blockers!.length === 0 ? null : (
                <ul aria-label="Why it can't start" className="flex flex-col gap-1 text-sm">
                  {blockers!.map((line) => (
                    <li key={line} className="text-destructive-foreground">
                      {line}
                    </li>
                  ))}
                </ul>
              )}
              {choices.length === 0 ? null : (
                <div className="flex flex-col gap-2">
                  <Heading>When</Heading>
                  {choices.length === 1 ? (
                    <div className="flex flex-col text-sm">
                      <span className="font-medium">{choices[0]!.label}</span>
                      {choices[0]!.notes.map((note) => (
                        <span key={note} className="text-muted-foreground text-xs">
                          {note}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <RadioGroup
                      aria-label="When"
                      value={choice?.at ?? NOW}
                      onValueChange={(value) => setWhen(String(value))}
                    >
                      {choices.map((one) => (
                        <label
                          key={one.at ?? NOW}
                          className="flex cursor-pointer items-start gap-3 rounded-lg px-3 py-2.5 text-sm has-data-checked:bg-accent"
                        >
                          <Radio value={one.at ?? NOW} className="mt-0.5" />
                          <span className="flex min-w-0 flex-1 flex-col">
                            <span className="font-medium text-sm">{one.label}</span>
                            {one.notes.map((note) => (
                              <span key={note} className="text-muted-foreground text-xs">
                                {note}
                              </span>
                            ))}
                          </span>
                          {one.suggested ? (
                            <span className="rounded-full bg-success/10 px-2 py-0.5 font-medium text-success-foreground text-xs dark:bg-success/20">
                              Suggested
                            </span>
                          ) : null}
                        </label>
                      ))}
                    </RadioGroup>
                  )}
                </div>
              )}
              {tips.length === 0 ? null : (
                <div className="flex flex-col gap-2">
                  <Heading>The agent suggests</Heading>
                  <ul className="flex list-disc flex-col gap-1 ps-4.5 text-sm">
                    {tips.map((tip) => (
                      <li key={tip}>{tip}</li>
                    ))}
                  </ul>
                </div>
              )}
              {plans.map((plan) => (
                <div key={plan.network} className="flex flex-col gap-2">
                  <Heading>
                    {production ? "Restart order" : "What happens"}
                    {plans.length > 1 ? ` on ${networkName(view.networks, plan.network)}` : ""}
                  </Heading>
                  <StepList
                    label={`Steps on ${networkName(view.networks, plan.network)}`}
                    steps={plan.steps}
                    note={stepNote}
                  />
                </div>
              ))}
              {two === null ? null : <p className="text-muted-foreground text-sm">{two}</p>}
              {production ? (
                <form
                  id={`${ids}-form`}
                  className="flex flex-col gap-1.5"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void go();
                  }}
                >
                  <Label htmlFor={`${ids}-typed`}>
                    <span>
                      Type <span className="font-semibold">production</span> to confirm
                    </span>
                  </Label>
                  <Input
                    id={`${ids}-typed`}
                    className="max-w-60"
                    autoComplete="off"
                    spellCheck={false}
                    value={typed}
                    onChange={(event) => setTyped(event.currentTarget.value)}
                  />
                </form>
              ) : null}
            </>
          )}
          <Refusal text={refusal} />
          <AgentMessage
            placeholder="Ask the agent, or tell it to change the plan"
            send={(message) =>
              sendToAgent(
                message,
                ticked,
                `The State page shows a plan to move ${bundleNames(
                  view,
                  request.bundles,
                )} to ${to} on ${listOf(ticked.map((slug) => networkName(view.networks, slug)))}.`,
              )
            }
          />
        </div>
      </DialogPanel>
      <DialogFooter>
        <Button variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button disabled={!ready || starting} onClick={() => void go()}>
          {starting ? <Spinner /> : null}
          {label}
        </Button>
      </DialogFooter>
    </>
  );
}
