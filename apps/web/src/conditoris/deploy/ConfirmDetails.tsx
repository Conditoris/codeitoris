/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { ClassificationView, PendingActionView, Verdict } from "@conditoris/client/deploy";

import { useBackendData } from "../useBackendData";
import { Section } from "./DeployOverviewSections";
import { parameterRows, readingText } from "./deployModel";
import { loadReleaseContent, releaseKey } from "./releaseContent";

/** The parameters as proposed, frozen. Every value is plain text. */
export function FrozenParameters({ action }: { readonly action: PendingActionView }) {
  const rows = parameterRows(action.parameters);
  return (
    <Section id="confirm-parameters" title="What will run">
      <dl className="grid grid-cols-[minmax(7rem,auto)_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-sm">
        {rows.map(([key, value]) => (
          <div key={key} className="contents">
            <dt className="text-muted-foreground">{key}</dt>
            <dd className="break-words">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="text-muted-foreground text-xs">
        Frozen when it was proposed, as <span className="font-mono">{action.parameterHash}</span>.
        If anything changes, this confirmation is refused.
      </p>
    </Section>
  );
}

/** The backend's own findings first: how many confirmers, and each rule with what fired it. */
export function Requirement({ action }: { readonly action: PendingActionView }) {
  const two = action.required >= 2;
  return (
    <Section id="confirm-requirement" title={two ? "Needs two confirmers" : "Needs one confirmer"}>
      {action.rules.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          {two
            ? "Someone asked for a second confirmer."
            : "No hard rule fired. Whoever confirms can still ask for a second confirmer."}
        </p>
      ) : (
        <ul aria-label="Rules that fired" className="flex flex-col gap-1.5 text-sm">
          {action.rules.map((hit) => (
            <li key={`${hit.rule}:${hit.path ?? ""}`} className="flex flex-col">
              <span>{hit.detail}</span>
              {hit.path == null ? null : (
                <span className="break-all font-mono text-muted-foreground text-xs">
                  {hit.path}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

const VERDICT: Record<Verdict, string> = {
  small: "Small change",
  large: "Bigger change",
};

/**
 * The classifier's reading. Its text comes from PR bodies, which anyone with a PR can write, so it
 * renders as one plain text node: never markdown, never a link.
 */
function AgentReading({ classification }: { readonly classification: ClassificationView }) {
  const verdict = classification.agentVerdict;
  return (
    <Section id="confirm-reading" title="The agent's reading">
      <p className="text-muted-foreground text-sm">
        A colleague's opinion, drawn from PR text. It can raise how many confirmers this needs,
        never lower it.
      </p>
      <div
        data-testid="agent-reading"
        className="rounded-lg border bg-muted/40 px-3 py-2.5 text-sm"
      >
        <p className="font-medium">{verdict == null ? "No verdict" : VERDICT[verdict]}</p>
        <p className="mt-1 whitespace-pre-wrap break-words">
          {classification.agentReasons.length === 0
            ? (classification.agentProblem ?? "")
            : readingText(classification.agentReasons)}
        </p>
      </div>
    </Section>
  );
}

/** The reading of the release the action ships. Shows nothing until the release was classified. */
export function ReleaseReading({
  network,
  release,
}: {
  readonly network: string;
  readonly release: string;
}) {
  const { state } = useBackendData(releaseKey(network, release), loadReleaseContent);
  const classification = state.kind === "loaded" ? state.data.classification : null;
  return classification == null ? null : <AgentReading classification={classification} />;
}
