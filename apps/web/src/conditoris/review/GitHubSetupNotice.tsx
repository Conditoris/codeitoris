/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import { useNavigate } from "@tanstack/react-router";
import { GithubIcon } from "lucide-react";
import { useEffect, useState } from "react";

import { Button } from "~/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "~/components/ui/empty";
import { Spinner } from "~/components/ui/spinner";
import { ensureLocalApi } from "~/localApi";

import { useAction } from "../useAction";
import { useBackendData } from "../useBackendData";
import type { AuthorisationView } from "./githubSchemas";
import { ACCOUNT_LINKS_URL, type SetupProblem, setupProblem } from "./gitHubSetup";
import { reviewApi } from "./reviewApi";

// GitHub and the dashboard hand control back within seconds of the person finishing there.
const WATCH_POLL_MS = 2_000;
const WATCH_FOR_MS = 10 * 60_000;

const loadAuthorisation = () => reviewApi.authorisation();

/**
 * The member's GitHub setup, read once and again on window focus. While `watching`, it is read
 * every 2 seconds, so a row fixes itself soon after the person finishes in the browser.
 */
export function useGitHubSetup() {
  const { state, reload } = useBackendData(null, loadAuthorisation);
  // The setup state a fix started from. Watching stops once the backend reports another one.
  const [watched, setWatched] = useState<{ readonly since: number; readonly from: string } | null>(
    null,
  );
  const current = state.kind === "loaded" ? state.data.state : null;
  const watching = watched !== null && watched.from === current;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reads the setup again when the person comes back from the browser.
  useEffect(() => {
    const onFocus = () => void reload();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [reload]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- polls the backend while the person authorises or links in the browser.
  useEffect(() => {
    if (watched === null || !watching) return;
    const interval = window.setInterval(() => {
      if (Date.now() - watched.since > WATCH_FOR_MS) setWatched(null);
      else void reload();
    }, WATCH_POLL_MS);
    return () => window.clearInterval(interval);
  }, [watching, watched, reload]);

  return {
    state,
    reload,
    watching,
    watch: () => {
      if (current !== null) setWatched({ since: Date.now(), from: current });
    },
  };
}

function openInBrowser(url: string) {
  return ensureLocalApi().shell.openExternal(url);
}

/**
 * One GitHub setup problem with the button that fixes it. `onRecheck` reads the setup again; the
 * caller also reloads whatever the problem blocked.
 */
export function GitHubSetupNotice({
  view,
  watching,
  onWatch,
  onRecheck,
}: {
  readonly view: AuthorisationView;
  readonly watching: boolean;
  readonly onWatch: () => void;
  readonly onRecheck: () => void;
}) {
  const navigate = useNavigate();
  const action = useAction<"fix">();
  const problem = setupProblem(view);
  if (problem === null) return null;

  const fix = (chosen: SetupProblem) => {
    switch (chosen.fix) {
      case "authorise":
        void action.run("fix", async () => {
          const { authorizeUrl } = await reviewApi.startAuthorisation();
          await openInBrowser(authorizeUrl);
          onWatch();
        });
        return;
      case "link":
        void action.run("fix", async () => {
          await openInBrowser(ACCOUNT_LINKS_URL);
          onWatch();
        });
        return;
      case "sign-in":
        void navigate({ to: "/codeitoris" });
        return;
      case "recheck":
        onRecheck();
    }
  };
  const error = action.errorFor("fix");

  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <GithubIcon />
        </EmptyMedia>
        <EmptyTitle>{problem.title}</EmptyTitle>
        <EmptyDescription>{problem.description}</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button
          variant={problem.fix === "authorise" || problem.fix === "link" ? "default" : "outline"}
          disabled={action.pending !== null}
          onClick={() => fix(problem)}
        >
          {action.pending === null ? null : <Spinner />}
          {problem.fixLabel}
        </Button>
        {watching ? (
          <p role="status" className="text-muted-foreground text-xs">
            Waiting for you to finish in the browser. This updates by itself.
          </p>
        ) : null}
        {error === null ? null : (
          <p role="alert" className="text-destructive-foreground text-xs">
            {error}
          </p>
        )}
      </EmptyContent>
    </Empty>
  );
}
