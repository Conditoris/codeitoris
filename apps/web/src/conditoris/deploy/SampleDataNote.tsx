/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import { DEPLOY_DATA_SOURCE } from "./deployApi";

/** Says the page shows fixtures, in a dev build started with `VITE_DEPLOY_SAMPLE=1`. */
export function SampleDataNote() {
  if (DEPLOY_DATA_SOURCE !== "sample") return null;
  return (
    <p className="text-muted-foreground text-sm">
      Sample data. Nothing here is real, and confirming runs nothing.
    </p>
  );
}
