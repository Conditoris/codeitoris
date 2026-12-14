/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { LiveGroupView, StateEventView, StateView } from "@conditoris/client/state";

const LEARNING_KINDS = new Set(["learning.added", "learning.vetoed"]);
const DAY_MS = 86_400_000;

/** The learning a change is about, for a link to the Learnings page. */
export function learningOf(event: StateEventView): string | null {
  return LEARNING_KINDS.has(event.kind) ? (event.ref ?? null) : null;
}

/** The page's one-line answer to "is production all right?". */
export function headline(view: StateView): string {
  if (view.project === "global") return "What changed in shared code";
  if (!view.listening) return "Codeitoris is not reading heartbeats yet";
  if (view.servers === 0) return "No production server has reported yet";
  if (view.serversReporting === 0) return "Every production server has gone quiet";
  const problems = view.problems.length;
  if (problems === 0) return "Production is up";
  return `Production is up, with ${problems === 1 ? "one problem" : `${problems} problems`}`;
}

export const reportingLabel = (reporting: number, known: number) => `${reporting} of ${known}`;

export function shortCommit(commit: string): string {
  return commit.slice(0, 7);
}

/** Each version the group's reporting servers run, with how many run it, most first. */
export function versionsOf(group: LiveGroupView): ReadonlyArray<string> {
  const counts = new Map<string, number>();
  for (const server of group.servers) {
    if (server.silent) continue;
    const commit = shortCommit(server.commit);
    counts.set(commit, (counts.get(commit) ?? 0) + 1);
  }
  return [...counts.entries()]
    .toSorted((a, b) => b[1] - a[1])
    .map(([commit, count]) => `${commit} on ${count}`);
}

/** Staging groups that run something other than production's group of the same name. */
export function stagingDifferences(view: StateView): ReadonlyArray<LiveGroupView> {
  const production = new Map(view.production.map((group) => [group.name, group]));
  return view.staging.filter((group) => {
    const live = production.get(group.name);
    return live === undefined || group.mixed || live.mixed || group.commit !== live.commit;
  });
}

/** The production group that changed version last. */
export function lastChange(view: StateView): LiveGroupView | null {
  let latest: LiveGroupView | null = null;
  for (const group of view.production) {
    if (group.since == null) continue;
    if (latest === null || Date.parse(group.since) > Date.parse(latest.since!)) latest = group;
  }
  return latest;
}

const startOfDay = (time: number) => {
  const date = new Date(time);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
};

/** "Today 09:58", "Yesterday 21:10", "Tomorrow 05:00" or "Dec 3", in the viewer's time zone. */
export function whenLabel(iso: string, now: number): string {
  const time = Date.parse(iso);
  const days = Math.round((startOfDay(now) - startOfDay(time)) / DAY_MS);
  const clock = new Date(time).toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
  });
  if (days === 0) return `Today ${clock}`;
  if (days === 1) return `Yesterday ${clock}`;
  if (days === -1) return `Tomorrow ${clock}`;
  const date = new Date(time).toLocaleDateString(undefined, { month: "short", day: "numeric" });
  return days < 0 ? `${date}, ${clock}` : date;
}
