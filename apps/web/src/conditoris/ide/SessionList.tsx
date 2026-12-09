/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { TaskRowView } from "@conditoris/client/board";
import {
  ChevronRightIcon,
  ClockIcon,
  CircleDotDashedIcon,
  FlaskConicalIcon,
  TriangleAlertIcon,
} from "lucide-react";
import { useState } from "react";

import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Menu, MenuPopup, MenuRadioGroup, MenuRadioItem, MenuTrigger } from "~/components/ui/menu";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { cn } from "~/lib/utils";

import { shortAge } from "../board/boardModel";
import { MemberAvatar } from "../board/MemberAvatar";
import type { SessionGrouping } from "./ideLayout";
import {
  type SessionGroup,
  type SessionRow,
  type SessionStateKind,
  taskMembers,
} from "./sessionModel";

const STATE_ICON: Record<SessionStateKind, { Icon: typeof ClockIcon; className: string }> = {
  waiting: { Icon: ClockIcon, className: "text-warning-foreground" },
  failing: { Icon: TriangleAlertIcon, className: "text-destructive-foreground" },
  testing: { Icon: FlaskConicalIcon, className: "text-info-foreground" },
  working: { Icon: CircleDotDashedIcon, className: "text-muted-foreground" },
};

const GROUPINGS: ReadonlyArray<{ readonly id: SessionGrouping; readonly label: string }> = [
  { id: "network", label: "Network" },
  { id: "status", label: "Status" },
  { id: "ticket", label: "Ticket" },
];

function RowDetails({ row, now }: { readonly row: SessionRow; readonly now: number }) {
  const facts = [
    ...row.states.map((state) => state.label),
    row.ticket === null ? null : `Ticket ${row.ticket}`,
    row.pullRequest === null ? null : `Pull request ${row.pullRequest}`,
    row.backend?.device == null ? null : `On ${row.backend.device}`,
    `Last activity ${shortAge(row.lastActivityAt, now)} ago`,
  ].filter((fact) => fact !== null);
  return (
    <ul className="flex flex-col gap-0.5 text-xs">
      {facts.map((fact) => (
        <li key={fact}>{fact}</li>
      ))}
    </ul>
  );
}

function SessionRowButton({
  row,
  selected,
  now,
  onSelect,
}: {
  readonly row: SessionRow;
  readonly selected: boolean;
  readonly now: number;
  readonly onSelect: () => void;
}) {
  const [first, ...rest] = row.states;
  const icon = first === undefined ? null : STATE_ICON[first.kind];
  return (
    <SharedTooltipTrigger
      side="right"
      label={<RowDetails row={row} now={now} />}
      render={
        <button
          type="button"
          aria-current={selected ? "true" : undefined}
          data-ide-session={row.key}
          onClick={onSelect}
          className={cn(
            "flex w-full min-w-0 flex-col gap-0.5 rounded-md px-2 py-1.5 text-left outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
            selected && "bg-accent",
          )}
        />
      }
    >
      <span className="flex min-w-0 items-center gap-1.5">
        <span className="min-w-0 flex-1 truncate text-sm">{row.title}</span>
        {row.unread > 0 ? (
          <Badge size="sm" aria-label={`${row.unread} unread`}>
            {row.unread}
          </Badge>
        ) : null}
      </span>
      <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
        {icon === null ? null : (
          <icon.Icon aria-hidden className={cn("size-3 shrink-0", icon.className)} />
        )}
        <span className="truncate">
          {first?.label ?? `Idle ${shortAge(row.lastActivityAt, now)}`}
        </span>
        {rest.length > 0 ? (
          <span className="shrink-0" aria-label={`and ${rest.length} more`}>
            +{rest.length}
          </span>
        ) : null}
      </span>
    </SharedTooltipTrigger>
  );
}

function TaskHeading({
  task,
  mine,
  teammateSessions,
  onOpenTask,
}: {
  readonly task: TaskRowView;
  readonly mine: number;
  readonly teammateSessions: number;
  readonly onOpenTask: (taskId: string) => void;
}) {
  const members = taskMembers(task);
  return (
    <div className="flex min-w-0 items-center gap-2 px-2 pt-2 pb-0.5">
      <span className="min-w-0 flex-1 truncate text-xs font-medium">{task.title}</span>
      <span className="flex shrink-0 -space-x-1">
        {members.slice(0, 3).map((member) => (
          <MemberAvatar
            key={member.id}
            member={member}
            className="size-4.5 ring-1 ring-background"
          />
        ))}
      </span>
      {teammateSessions > 0 ? (
        <Button
          variant="ghost"
          size="xs"
          className="shrink-0"
          aria-label={`${teammateSessions} teammates' sessions, open the task`}
          onClick={() => onOpenTask(task.id)}
        >
          +{teammateSessions}
        </Button>
      ) : (
        <span className="shrink-0 text-xs text-muted-foreground" aria-label={`${mine} sessions`}>
          {task.sessionCount}
        </span>
      )}
    </div>
  );
}

function TeamGroup({
  tasks,
  onJoin,
}: {
  readonly tasks: ReadonlyArray<TaskRowView>;
  readonly onJoin: (task: TaskRowView) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [joining, setJoining] = useState<string | null>(null);
  if (tasks.length === 0) return null;
  return (
    <section aria-label="Team" className="mt-2 border-t pt-2">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex w-full items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        <ChevronRightIcon aria-hidden className={cn("size-3.5", open && "rotate-90")} />
        Team
        <span className="ml-auto">{tasks.length}</span>
      </button>
      {open
        ? tasks.map((task) => (
            <div key={task.id} className="flex min-w-0 items-center gap-2 px-2 py-1">
              <MemberAvatar member={task.owner} className="size-4.5" />
              <span className="min-w-0 flex-1 truncate text-sm">
                {task.title}
                <span className="text-muted-foreground"> · {task.owner.name}</span>
              </span>
              {task.canJoin ? (
                <Button
                  size="xs"
                  variant="outline"
                  disabled={joining !== null}
                  onClick={() => {
                    setJoining(task.id);
                    void onJoin(task).finally(() => setJoining(null));
                  }}
                >
                  Join
                </Button>
              ) : null}
            </div>
          ))
        : null}
    </section>
  );
}

/** The person's sessions under their tasks, grouped by network, status or ticket. */
export function SessionList({
  groups,
  team,
  selectedKey,
  grouping,
  now,
  loadNote,
  onGrouping,
  onSelect,
  onOpenTask,
  onJoin,
}: {
  readonly groups: ReadonlyArray<SessionGroup>;
  readonly team: ReadonlyArray<TaskRowView>;
  readonly selectedKey: string | null;
  readonly grouping: SessionGrouping;
  readonly now: number;
  /** Why tasks are missing, when the backend could not be read. */
  readonly loadNote: string | null;
  readonly onGrouping: (grouping: SessionGrouping) => void;
  readonly onSelect: (row: SessionRow) => void;
  readonly onOpenTask: (taskId: string) => void;
  readonly onJoin: (task: TaskRowView) => Promise<void>;
}) {
  return (
    <nav aria-label="Sessions" data-ide-region="sessions" className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-9 shrink-0 items-center justify-between gap-2 border-b px-3">
        <span className="text-xs font-medium">Sessions</span>
        <Menu>
          <MenuTrigger render={<Button variant="ghost" size="xs" />}>
            By {GROUPINGS.find((option) => option.id === grouping)?.label.toLowerCase()}
          </MenuTrigger>
          <MenuPopup align="end">
            <MenuRadioGroup
              value={grouping}
              onValueChange={(value) => onGrouping(value as SessionGrouping)}
            >
              {GROUPINGS.map((option) => (
                <MenuRadioItem key={option.id} value={option.id}>
                  {option.label}
                </MenuRadioItem>
              ))}
            </MenuRadioGroup>
          </MenuPopup>
        </Menu>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
        {loadNote === null ? null : (
          <p role="status" className="px-2 pb-2 text-xs text-muted-foreground">
            {loadNote}
          </p>
        )}
        {groups.length === 0 ? (
          <p className="px-2 py-3 text-sm text-muted-foreground">
            No sessions yet. Start a chat or a ticket and it shows here.
          </p>
        ) : null}
        {groups.map((group) => (
          <section key={group.key} aria-label={group.label} className="mb-2">
            <h3 className="truncate px-2 pt-1 text-xs font-semibold text-muted-foreground">
              {group.label}
            </h3>
            {group.blocks.map((block) => (
              <div key={block.task?.id ?? block.rows[0]!.key}>
                {block.task === null ? null : (
                  <TaskHeading
                    task={block.task}
                    mine={block.rows.length}
                    teammateSessions={block.teammateSessions}
                    onOpenTask={onOpenTask}
                  />
                )}
                {block.rows.map((row) => (
                  <SessionRowButton
                    key={row.key}
                    row={row}
                    now={now}
                    selected={row.key === selectedKey}
                    onSelect={() => onSelect(row)}
                  />
                ))}
              </div>
            ))}
          </section>
        ))}
        <TeamGroup tasks={team} onJoin={onJoin} />
      </div>
    </nav>
  );
}
