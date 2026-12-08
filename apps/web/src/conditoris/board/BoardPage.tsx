/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { TaskRowView, WaitingView } from "@conditoris/client/board";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { ArrowUpIcon, CircleAlertIcon, LayoutGridIcon } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";

import { Alert, AlertAction, AlertDescription, AlertTitle } from "~/components/ui/alert";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "~/components/ui/empty";
import { InputGroup, InputGroupAddon, InputGroupInput } from "~/components/ui/input-group";
import { ScrollArea } from "~/components/ui/scroll-area";
import { SidebarInset } from "~/components/ui/sidebar";
import { Skeleton } from "~/components/ui/skeleton";
import { WorkspaceBreadcrumb, WorkspaceBreadcrumbItem } from "~/components/WorkspaceBreadcrumb";
import { WorkspacePageHeader } from "~/components/WorkspacePageHeader";
import { isElectron } from "~/env";
import { workspaceAreaProps } from "~/lib/workspaceFocus";
import { cn } from "~/lib/utils";

import { useCodeitorisStatusStore } from "../codeitorisStatusStore";
import { describeAge } from "../connectionPresentation";
import { StatusPill } from "../StatusPill";
import { boardApi } from "./boardApi";
import { avatarMember, latestSummary, peopleLine, shortAge, taskPresentation } from "./boardModel";
import { useBoardStore } from "./boardStore";
import { MemberAvatar } from "./MemberAvatar";
import { TaskDetail } from "./TaskDetail";
import { useNow } from "./useNow";

function errorText(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

function QuestionRow({ item, now }: { readonly item: WaitingView; readonly now: number }) {
  const [answer, setAnswer] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const send = async (event: FormEvent) => {
    event.preventDefault();
    const text = answer.trim();
    if (text === "" || sending) return;
    setSending(true);
    setError(null);
    try {
      await boardApi.answerQuestion(item.id, text);
      const board = useBoardStore.getState().board;
      if (board !== null) {
        useBoardStore.setState({
          board: { ...board, waiting: board.waiting.filter((waiting) => waiting.id !== item.id) },
        });
      }
    } catch (cause) {
      setError(errorText(cause));
      setSending(false);
    }
  };

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="flex flex-col">
        <span className="text-sm">{item.text}</span>
        <span className="text-xs text-muted-foreground">
          {item.from}'s agent asked in {item.taskTitle}
          {item.at ? ` · ${describeAge(item.at, now)}` : ""}
        </span>
      </div>
      <form className="max-w-[520px]" onSubmit={(event) => void send(event)}>
        <InputGroup>
          <InputGroupInput
            aria-label={`Answer ${item.from}'s agent`}
            placeholder="Answer your agent"
            maxLength={2000}
            value={answer}
            disabled={sending}
            onChange={(event) => setAnswer(event.target.value)}
          />
          <InputGroupAddon align="inline-end">
            <Button
              type="submit"
              size="icon-xs"
              aria-label="Send answer"
              disabled={sending || answer.trim() === ""}
            >
              <ArrowUpIcon />
            </Button>
          </InputGroupAddon>
        </InputGroup>
      </form>
      {error === null ? null : (
        <p role="alert" className="text-xs text-destructive-foreground">
          {error}
        </p>
      )}
    </div>
  );
}

function NeedsYou({
  waiting,
  now,
  onOpenTask,
}: {
  readonly waiting: ReadonlyArray<WaitingView>;
  readonly now: number;
  readonly onOpenTask: (taskId: string) => void;
}) {
  if (waiting.length === 0) return null;
  return (
    <section aria-labelledby="board-needs-you" className="flex flex-col">
      <h3 id="board-needs-you" className="mb-1 flex items-center gap-2 text-base font-semibold">
        Needs you <Badge variant="warning">{waiting.length}</Badge>
      </h3>
      {waiting.map((item) => (
        <div
          key={`${item.kind}:${item.id}`}
          className="grid grid-cols-[14px_minmax(0,1fr)_auto] items-start gap-3 border-t py-3 last:border-b"
        >
          <CircleAlertIcon aria-hidden className="mt-0.5 size-3.5 text-warning-foreground" />
          {item.kind === "question" ? (
            <QuestionRow item={item} now={now} />
          ) : (
            <div className="flex min-w-0 flex-col">
              <span className="text-sm">
                {item.from}'s agent offers a handoff: {item.text}
              </span>
              <span className="text-xs text-muted-foreground">
                {item.taskTitle}. Your agent sees it on its next call and can take it.
              </span>
            </div>
          )}
          {item.kind === "question" ? (
            <span />
          ) : (
            <Button size="sm" variant="outline" onClick={() => onOpenTask(item.taskId)}>
              Open task
            </Button>
          )}
        </div>
      ))}
    </section>
  );
}

function TaskRow({
  row,
  selected,
  viewerId,
  now,
  onSelect,
}: {
  readonly row: TaskRowView;
  readonly selected: boolean;
  readonly viewerId: string | null;
  readonly now: number;
  readonly onSelect: () => void;
}) {
  const state = taskPresentation(row);
  const latest = latestSummary(row);
  const person = avatarMember(row, viewerId);
  return (
    <button
      type="button"
      aria-current={selected ? "true" : undefined}
      onClick={onSelect}
      className={cn(
        "-mx-2.5 grid cursor-pointer grid-cols-[92px_minmax(0,1fr)] items-center gap-x-3.5 gap-y-1 rounded-lg px-2.5 py-2 text-left outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:grid-cols-[92px_minmax(0,1fr)_150px_56px]",
        selected && "bg-accent",
      )}
    >
      <StatusPill label={state.label} tone={state.tone} glyph={state.glyph} className="w-fit" />
      <span className="flex min-w-0 flex-col">
        <span className="truncate font-medium">{row.title}</span>
        <span className="truncate text-muted-foreground">
          {latest ?? "No summary from its agent yet."}
        </span>
      </span>
      <span className="col-start-2 flex min-w-0 items-center gap-2 text-sm sm:col-start-auto">
        <MemberAvatar member={person} />
        <span className="truncate">
          {peopleLine(row, viewerId)}
          {row.sessionCount > 1 ? ` · ${row.sessionCount} sessions` : ""}
        </span>
      </span>
      <span className="hidden text-right text-xs text-muted-foreground sm:block">
        {shortAge(row.lastActivityAt, now)}
      </span>
    </button>
  );
}

function TaskGroup({
  title,
  rows,
  empty,
  selectedId,
  viewerId,
  now,
  onSelect,
}: {
  readonly title: string;
  readonly rows: ReadonlyArray<TaskRowView>;
  readonly empty: string;
  readonly selectedId: string | null;
  readonly viewerId: string | null;
  readonly now: number;
  readonly onSelect: (taskId: string) => void;
}) {
  return (
    <section className="flex flex-col">
      <h3 className="mb-1.5 text-base font-semibold">
        {title} <span className="text-sm font-normal text-muted-foreground">{rows.length}</span>
      </h3>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">{empty}</p>
      ) : (
        rows.map((row) => (
          <TaskRow
            key={row.id}
            row={row}
            selected={row.id === selectedId}
            viewerId={viewerId}
            now={now}
            onSelect={() => onSelect(row.id)}
          />
        ))
      )}
    </section>
  );
}

function LoadingRows() {
  return (
    <div className="flex flex-col gap-3" aria-busy="true" aria-label="Loading the board">
      <Skeleton className="h-5 w-32" />
      <Skeleton className="h-10 w-full" />
      <Skeleton className="h-10 w-full" />
      <Skeleton className="h-5 w-40" />
      <Skeleton className="h-10 w-full" />
    </div>
  );
}

function FeedNote({ now }: { readonly now: number }) {
  const feed = useBoardStore((state) => state.feed);
  const loadedAt = useBoardStore((state) => state.loadedAt);
  if (feed === "live") return <span className="text-xs text-muted-foreground">Updated live</span>;
  if (feed === "stale" && loadedAt !== null) {
    return (
      <span role="status" className="text-xs text-warning-foreground">
        Reconnecting. Showing the board from {describeAge(loadedAt, now)}.
      </span>
    );
  }
  return feed === "connecting" ? (
    <span className="text-xs text-muted-foreground">Connecting</span>
  ) : null;
}

function SignedOutBoard() {
  const navigate = useNavigate();
  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <LayoutGridIcon />
        </EmptyMedia>
        <EmptyTitle>Sign in to see the Board</EmptyTitle>
        <EmptyDescription>
          The Board lists what your team's agents are working on. It needs this machine signed in to
          your team's Conditoris backend.
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button variant="outline" onClick={() => void navigate({ to: "/codeitoris" })}>
          Open Codeitoris settings
        </Button>
      </EmptyContent>
    </Empty>
  );
}

/** The team activity board: what waits on you, your tasks, then the team's. See plan 7.5. */
export function BoardPage() {
  const navigate = useNavigate();
  const search = useSearch({ from: "/_chat/board" });
  const selectedId = search.task ?? null;
  const signedIn = useCodeitorisStatusStore((state) => state.status?.account.state === "signed-in");
  const viewerId = useCodeitorisStatusStore((state) =>
    state.status?.account.state === "signed-in"
      ? (state.status.account.session?.member.id ?? null)
      : null,
  );
  const board = useBoardStore((state) => state.board);
  const loadError = useBoardStore((state) => state.loadError);
  const load = useBoardStore((state) => state.load);
  const now = useNow();

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reads the board when the page opens, in case the sidebar's stream has not delivered it yet.
  useEffect(() => {
    if (signedIn && useBoardStore.getState().board === null) void load();
  }, [signedIn, load]);

  const select = (taskId: string | null) =>
    void navigate({ to: "/board", search: taskId === null ? {} : { task: taskId } });

  const team = board?.team.flatMap((group) => group.tasks) ?? [];

  return (
    <SidebarInset
      {...workspaceAreaProps("board", 1)}
      className="h-dvh min-h-0 overflow-hidden overscroll-y-none"
    >
      <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-background">
        <WorkspacePageHeader electron={isElectron} className="relative bg-background">
          <WorkspaceBreadcrumb ariaLabel="Board breadcrumb">
            <WorkspaceBreadcrumbItem current>
              <h1 className="truncate">Board</h1>
            </WorkspaceBreadcrumbItem>
          </WorkspaceBreadcrumb>
          {signedIn ? <FeedNote now={now} /> : null}
        </WorkspacePageHeader>
        {!signedIn ? (
          <SignedOutBoard />
        ) : (
          <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
            <ScrollArea className="min-h-0 flex-1">
              <div className="flex flex-col gap-6 px-5 pt-5 pb-10 sm:px-7">
                <div className="flex flex-col gap-1">
                  <h2 className="text-xl font-semibold">What everyone's agents are doing</h2>
                  <p className="text-sm text-muted-foreground">
                    Each task is one piece of work, started from a chat. Things waiting on you come
                    first, then your tasks, then the team's.
                  </p>
                </div>
                {loadError !== null ? (
                  <Alert variant="warning">
                    <AlertTitle>
                      {board === null ? "Can't load the Board" : "The Board may be out of date"}
                    </AlertTitle>
                    <AlertDescription>{loadError}</AlertDescription>
                    <AlertAction>
                      <Button size="compact" variant="outline" onClick={() => void load()}>
                        Try again
                      </Button>
                    </AlertAction>
                  </Alert>
                ) : null}
                {board === null ? (
                  loadError === null ? (
                    <LoadingRows />
                  ) : null
                ) : (
                  <>
                    <NeedsYou waiting={board.waiting} now={now} onOpenTask={select} />
                    <TaskGroup
                      title="Your tasks"
                      rows={board.mine}
                      empty="No tasks yet. Start a chat and its first prompt becomes a task here."
                      selectedId={selectedId}
                      viewerId={viewerId}
                      now={now}
                      onSelect={select}
                    />
                    <TaskGroup
                      title="The rest of the team"
                      rows={team}
                      empty="Nobody else has a task open right now."
                      selectedId={selectedId}
                      viewerId={viewerId}
                      now={now}
                      onSelect={select}
                    />
                  </>
                )}
              </div>
            </ScrollArea>
            <aside
              aria-label="Selected task"
              className="min-h-0 border-t bg-card lg:w-[380px] lg:shrink-0 lg:border-t-0 lg:border-l xl:w-[420px]"
            >
              <ScrollArea className="h-full">
                <TaskDetail taskId={selectedId} viewerId={viewerId} now={now} />
              </ScrollArea>
            </aside>
          </div>
        )}
      </div>
    </SidebarInset>
  );
}
