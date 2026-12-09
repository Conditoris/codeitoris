/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import { Alert, AlertAction, AlertDescription, AlertTitle } from "~/components/ui/alert";
import { Button } from "~/components/ui/button";

import { LoadProblem } from "../ConditorisPageShell";
import { useCodeitorisStatusStore } from "../codeitorisStatusStore";
import type { BackendData } from "../useBackendData";

/**
 * Why the page has no data or old data. An unreachable backend gets its own words, since trying
 * again only helps once it is back.
 */
export function SummariesProblem({
  state,
  what,
  onRetry,
}: {
  readonly state: BackendData<unknown>;
  readonly what: string;
  readonly onRetry: () => void;
}) {
  const unreachable = useCodeitorisStatusStore(
    (store) => store.status?.reachability?.reachable === false,
  );
  if (state.kind === "loading") return null;
  if (state.kind === "loaded" && state.staleBecause === null) return null;
  if (!unreachable) return <LoadProblem state={state} what={what} onRetry={onRetry} />;
  return (
    <Alert variant="warning">
      <AlertTitle>Can't reach your team's backend</AlertTitle>
      <AlertDescription>
        {state.kind === "loaded"
          ? `This is the ${what} as it was when the backend last answered. The page catches up once it's back.`
          : `Codeitoris shows the ${what} once the backend answers again.`}
      </AlertDescription>
      <AlertAction>
        <Button size="compact" variant="outline" onClick={onRetry}>
          Try again
        </Button>
      </AlertAction>
    </Alert>
  );
}
