/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { Classification, PendingAction } from "@conditoris/client/deploy";

import { Section } from "./DeployOverviewSections";
import { parameterRows, readingText } from "./deployModel";

/** The parameters the agent proposed, frozen. Every value is plain text. */
export function FrozenParameters({ action }: { readonly action: PendingAction }) {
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
        <dt className="text-muted-foreground">network</dt>
        <dd>{action.network}</dd>
        <dt className="text-muted-foreground">environment</dt>
        <dd>{action.environment}</dd>
      </dl>
      <p className="text-muted-foreground text-xs">
        Frozen when the agent proposed it, as{" "}
        <span className="font-mono">{action.parameterHash}</span>. If anything changes, this
        confirmation is refused.
      </p>
    </Section>
  );
}

/** The backend's own findings first: how many confirmers, and each hard rule with its file. */
export function Requirement({ action }: { readonly action: PendingAction }) {
  const two = action.required >= 2;
  return (
    <Section id="confirm-requirement" title={two ? "Needs two confirmers" : "Needs one confirmer"}>
      {action.rules.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          {two
            ? "Someone asked for a second confirmer."
            : "No hard rule fired. Anyone confirming can still ask for a second confirmer."}
        </p>
      ) : (
        <ul aria-label="Rules that fired" className="flex flex-col gap-1.5 text-sm">
          {action.rules.map((hit) => (
            <li key={`${hit.rule}:${hit.file ?? ""}`} className="flex flex-col">
              <span>{hit.rule}</span>
              {hit.file == null ? null : (
                <span className="break-all font-mono text-muted-foreground text-xs">
                  {hit.file}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

const VERDICT: Record<"small" | "large", string> = {
  small: "Small change",
  large: "Bigger change",
};

/**
 * The classifier's reading. Its text comes from PR bodies, which anyone with a PR can write, so it
 * renders as one plain text node: never markdown, never a link.
 */
export function AgentReading({ classification }: { readonly classification: Classification }) {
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
        <p className="font-medium">
          {classification.verdict === null ? "No verdict" : VERDICT[classification.verdict]}
        </p>
        <p className="mt-1 whitespace-pre-wrap break-words">
          {readingText(classification.reasons)}
        </p>
      </div>
    </Section>
  );
}
