/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { TaskRowView } from "@conditoris/client/board";
import type { WorktreeRepoView } from "@conditoris/client/worktree";
import { ChevronRightIcon } from "lucide-react";
import type { ReactNode, Ref } from "react";

import { Button } from "~/components/ui/button";
import { Menu, MenuItem, MenuItemDetail, MenuPopup, MenuTrigger } from "~/components/ui/menu";

import type { SessionRow } from "./sessionModel";

export interface HeaderPick {
  readonly key: string;
  readonly label: string;
  readonly detail?: string | undefined;
  readonly onPick: () => void;
}

function Segment({
  label,
  title,
  picks,
  onClick,
  current = false,
}: {
  readonly label: string;
  readonly title: string;
  readonly picks?: ReadonlyArray<HeaderPick>;
  readonly onClick?: () => void;
  readonly current?: boolean;
}) {
  const props = {
    variant: "ghost",
    size: "xs",
    "aria-label": `${title}: ${label}`,
    "aria-current": current ? "location" : undefined,
    title: label,
    className: "min-w-0 max-w-64 shrink justify-start",
  } as const;
  const text = <span className="truncate">{label}</span>;
  return (
    <li className="flex min-w-0 items-center">
      {picks === undefined ? (
        <Button {...props} onClick={onClick}>
          {text}
        </Button>
      ) : (
        <Menu>
          <MenuTrigger render={<Button {...props} />}>{text}</MenuTrigger>
          <MenuPopup align="start" className="max-h-96">
            {picks.length === 0 ? (
              <MenuItem disabled>Nothing else to pick</MenuItem>
            ) : (
              picks.map((pick) => (
                <MenuItem key={pick.key} onClick={pick.onPick}>
                  <span className="max-w-72 truncate">{pick.label}</span>
                  {pick.detail === undefined ? null : (
                    <MenuItemDetail>{pick.detail}</MenuItemDetail>
                  )}
                </MenuItem>
              ))
            )}
          </MenuPopup>
        </Menu>
      )}
    </li>
  );
}

const Separator = () => (
  <li aria-hidden className="flex shrink-0 items-center text-muted-foreground">
    <ChevronRightIcon className="size-3" />
  </li>
);

/**
 * Network, task, session, repository, branch and file, always on screen. A session with
 * subagents also names the agent whose work shows. Network, task, session and agent open
 * pickers, repository and branch reveal the repository in the tree, and the file opens a picker
 * of the open tabs. The ticket and pull request sit beside it.
 */
export function ContextHeader({
  ref,
  network,
  task,
  session,
  repo,
  file,
  networkPicks,
  taskPicks,
  sessionPicks,
  agent,
  agentPicks,
  filePicks,
  onRevealRepo,
  extra,
}: {
  readonly ref?: Ref<HTMLDivElement>;
  readonly network: string;
  readonly task: TaskRowView | null;
  readonly session: SessionRow;
  readonly repo: WorktreeRepoView | null;
  readonly file: string | null;
  readonly networkPicks: ReadonlyArray<HeaderPick>;
  readonly taskPicks: ReadonlyArray<HeaderPick>;
  readonly sessionPicks: ReadonlyArray<HeaderPick>;
  /** The subagent whose work shows, or null for the session itself. */
  readonly agent: string | null;
  /** The session and its subagents. Empty when it has none. */
  readonly agentPicks: ReadonlyArray<HeaderPick>;
  readonly filePicks: ReadonlyArray<HeaderPick>;
  readonly onRevealRepo: (path: string) => void;
  readonly extra: ReactNode;
}) {
  const repoName =
    repo === null ? null : (repo.gitHubName?.split("/")[1] ?? (repo.path || "repository"));
  return (
    <div ref={ref} data-ide-region="header" className="flex min-w-0 flex-1 items-center gap-3">
      <nav aria-label="You are looking at" className="min-w-0 flex-1">
        <ol className="flex min-w-0 items-center gap-0.5">
          <Segment title="Network" label={network} picks={networkPicks} />
          <Separator />
          <Segment title="Task" label={task?.title ?? "No task"} picks={taskPicks} />
          <Separator />
          <Segment title="Session" label={session.title} picks={sessionPicks} />
          {agentPicks.length === 0 ? null : (
            <>
              <Separator />
              <Segment title="Agent" label={agent ?? "Main agent"} picks={agentPicks} />
            </>
          )}
          {repo === null || repoName === null ? null : (
            <>
              <Separator />
              <Segment
                title="Repository"
                label={repoName}
                onClick={() => onRevealRepo(repo.path)}
              />
              <Separator />
              <Segment
                title="Branch"
                label={repo.branch ?? "detached"}
                onClick={() => onRevealRepo(repo.path)}
              />
            </>
          )}
          <Separator />
          <Segment
            title="File"
            label={file === null ? "No file" : (file.split("/").at(-1) ?? file)}
            picks={filePicks}
            current
          />
        </ol>
      </nav>
      <div className="flex shrink-0 items-center gap-1">{extra}</div>
    </div>
  );
}
