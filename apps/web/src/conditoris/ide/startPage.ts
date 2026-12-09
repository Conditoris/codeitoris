import { useNavigate, useRouter } from "@tanstack/react-router";
import * as Schema from "effect/Schema";
import { useEffect } from "react";

import { isElectron } from "~/env";
import { useLocalStorage } from "~/hooks/useLocalStorage";

export type StartPage = "ide" | "chat";

const START_PAGE_KEY = "codeitoris.startPage";
const StartPageSchema = Schema.Literals(["ide", "chat"]);

export function useStartPage() {
  return useLocalStorage<StartPage, StartPage>(START_PAGE_KEY, "ide", StartPageSchema);
}

/** The path the app opened on, read before upstream's start page swaps `/` for a new draft. */
export function openedOn(location: Pick<Location, "pathname" | "hash">, electron: boolean) {
  if (!electron) return location.pathname;
  const path = location.hash.replace(/^#/, "").split("?")[0] ?? "";
  return path === "" ? "/" : path;
}

const startPath = typeof window === "undefined" ? "/" : openedOn(window.location, isElectron);
let decided = false;

/** Whether this run should move from where it opened to the IDE page. Runs once per app run. */
export function shouldStartOnIde(start: string, setting: StartPage, current: string) {
  return setting === "ide" && start === "/" && (current === "/" || current.startsWith("/draft/"));
}

/**
 * Sends an app that opened on its start page to the IDE page, once per run, unless the person
 * chose the chat view. A draft upstream opened for the start page in the meantime stays a draft.
 */
export function useStartOnIde() {
  const navigate = useNavigate();
  const router = useRouter();
  const [setting] = useStartPage();
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- leaves the start page for the IDE page once per app run.
  useEffect(() => {
    if (decided) return;
    decided = true;
    const current = router.state.location.pathname;
    // A router on memory history, as in browser tests, doesn't follow the window's address.
    if (current !== openedOn(window.location, isElectron)) return;
    if (shouldStartOnIde(startPath, setting, current)) {
      void navigate({ to: "/ide", replace: true });
    }
  }, [navigate, router, setting]);
}
