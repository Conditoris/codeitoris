/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { BundleView, PipelineNetwork } from "@conditoris/client/pipeline";

import { countLabel, goesLine } from "./pipelineModel";

/** What moves: each bundle with how many changes it carries and where they go. */
export function BundleList({
  bundles,
  networks,
  to,
}: {
  readonly bundles: ReadonlyArray<BundleView>;
  readonly networks: ReadonlyArray<PipelineNetwork>;
  /** Slugs of the networks it goes to. */
  readonly to: ReadonlyArray<string>;
}) {
  return (
    <ul aria-label="What moves" className="flex flex-col gap-2 text-sm">
      {bundles.map((bundle) => (
        <li key={bundle.id} className="flex flex-col">
          <span className="flex gap-2">
            <span className="font-medium">{bundle.name}</span>
            <span className="text-muted-foreground">{countLabel(bundle.changes)}</span>
          </span>
          <span className="text-muted-foreground text-xs">{goesLine(bundle, networks, to)}</span>
        </li>
      ))}
    </ul>
  );
}
