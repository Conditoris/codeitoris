/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { AgentSessionView, TaskRowView } from "@conditoris/client/board";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import { PanelLeftIcon, PanelsTopLeftIcon } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";

import { RenderErrorBoundary } from "~/components/RenderErrorBoundary";
import { Button } from "~/components/ui/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "~/components/ui/empty";
import { SidebarInset } from "~/components/ui/sidebar";
import { toastManager } from "~/components/ui/toast";
import { WorkspaceBreadcrumb, WorkspaceBreadcrumbItem } from "~/components/WorkspaceBreadcrumb";
import { WorkspacePageHeader } from "~/components/WorkspacePageHeader";
import { isElectron } from "~/env";
import { workspaceAreaProps } from "~/lib/workspaceFocus";
import { useProjects, useVisibleThreadShells } from "~/state/entities";

import { boardApi } from "../board/boardApi";
import { useBoardStore } from "../board/boardStore";
import { useNow } from "../board/useNow";
import { useCodeitorisStatusStore } from "../codeitorisStatusStore";
import { useBackendData } from "../useBackendData";
import { ContextHeader, type HeaderPick } from "./ContextHeader";
import { DraftWorkspace } from "../corrections/DraftWorkspace";
import { draftsElsewhere, OtherMachineDrafts } from "../corrections/OtherMachineDrafts";
import { useCorrections } from "../corrections/useCorrections";
import type { Reveal } from "./FilePane";
import { FileViewer } from "./FileViewer";
import { GoToFileDialog } from "./GoToFileDialog";
import { TestPilotPopoutHost } from "../testpilot/TestPilotTab";
import { IdeDrawer } from "./IdeDrawer";
import { DRAWER_SHARE, SESSIONS_WIDTH, TREE_WIDTH, useIdeLayout } from "./ideLayout";
import { SessionList } from "./SessionList";
import {
  findTaskIn,
  groupSessions,
  type SessionGroup,
  type SessionRow,
  sessionRows,
  sessionsByThread,
  teamTasks,
} from "./sessionModel";
import { Splitter } from "./Splitter";
import { useIdeKeymap } from "./useIdeKeymap";
import { useOpenSessionDraft } from "./useOpenSessionDraft";
import { useUnread } from "./useUnread";
import { useWorktree } from "./useWorktree";
import { WorktreeTree } from "./WorktreeTree";
import { changesByPath, repoOf } from "./worktreeModel";

const NO_SESSIONS: ReadonlyArray<AgentSessionView> = [];

const loadSessions = (key: string) =>
  key === "" ? Promise.resolve(NO_SESSIONS) : boardApi.sessions();

const joinPrompt = (task: TaskRowView) =>
  [
    `Join ${task.owner.name}'s task "${task.title}".`,
    `First call session_open with taskId "${task.id}".`,
    "Then read the task's context and messages and tell me what is left to pick up.",
  ].join(" ");

const taskRepos = (task: TaskRowView) => [
  ...new Set([
    ...task.branches.map((branch) => branch.repo),
    ...task.sessions.flatMap((session) => session.repos.map((repo) => repo.name)),
  ]),
];

function picksFrom(
  groups: ReadonlyArray<SessionGroup>,
  onSelect: (row: SessionRow) => void,
): {
  readonly networks: ReadonlyArray<HeaderPick>;
  readonly tasks: ReadonlyArray<HeaderPick>;
  readonly sessions: ReadonlyArray<HeaderPick>;
} {
  const blocks = groups.flatMap((group) => group.blocks);
  return {
    networks: groups.map((group) => ({
      key: group.key,
      label: group.label,
      detail: String(group.blocks.reduce((sum, block) => sum + block.rows.length, 0)),
      onPick: () => onSelect(group.blocks[0]!.rows[0]!),
    })),
    tasks: blocks.flatMap((block) =>
      block.task === null
        ? []
        : [
            {
              key: block.task.id,
              label: block.task.title,
              detail: String(block.rows.length),
              onPick: () => onSelect(block.rows[0]!),
            },
          ],
    ),
    sessions: blocks
      .flatMap((block) => block.rows)
      .map((row) => ({
        key: row.key,
        label: row.title,
        detail: row.states[0]?.label,
        onPick: () => onSelect(row),
      })),
  };
}

interface WorkspaceProps {
  readonly row: SessionRow;
  readonly folder: string;
  readonly task: TaskRowView | null;
  readonly network: string;
  readonly picks: ReturnType<typeof picksFrom>;
  readonly sessionsColumn: ReactNode;
  readonly onToggleSessions: () => void;
}

/** One session's header, tree, open files and drawer. Keyed by session, so tabs belong to it. */
function SessionWorkspace({
  row,
  folder,
  task,
  network,
  picks,
  sessionsColumn,
  onToggleSessions,
}: WorkspaceProps) {
  const { layout, update } = useIdeLayout();
  const worktreeState = useWorktree(folder);
  const worktree = worktreeState.kind === "loaded" ? worktreeState.data : null;
  const changes = changesByPath(worktree);
  const [tabs, setTabs] = useState<ReadonlyArray<string>>([]);
  const [active, setActive] = useState<string | null>(null);
  const [finder, setFinder] = useState<"goToFile" | "recentFiles" | null>(null);
  const [reveal, setReveal] = useState<Reveal | null>(null);
  const corrections = useCorrections({
    sessionId: row.backend?.id ?? null,
    folder,
    worktree,
    changes,
  });
  const headerRef = useRef<HTMLDivElement>(null);
  const viewerRef = useRef<HTMLDivElement>(null);
  const columnRef = useRef<HTMLDivElement>(null);
  const threadRef = scopeThreadRef(row.thread.environmentId, row.thread.id);

  const open = (path: string) => {
    setTabs((current) => (current.includes(path) ? current : [...current, path]));
    setActive(path);
  };
  const close = (path: string) => {
    const index = tabs.indexOf(path);
    const rest = tabs.filter((tab) => tab !== path);
    setTabs(rest);
    if (active === path) setActive(rest[Math.min(index, rest.length - 1)] ?? null);
  };
  const step = (by: number) => {
    if (active === null || tabs.length < 2) return;
    const index = (tabs.indexOf(active) + by + tabs.length) % tabs.length;
    setActive(tabs[index]!);
  };
  const focusViewer = () =>
    viewerRef.current?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus() ??
    viewerRef.current?.focus();

  useIdeKeymap((action) => {
    switch (action) {
      case "searchEverywhere":
      case "goToFile":
        setFinder("goToFile");
        return true;
      case "recentFiles":
        setFinder("recentFiles");
        return true;
      case "toggleTree":
        update({ treeOpen: !layout.treeOpen });
        return true;
      case "toggleTerminal": {
        const showing = layout.drawerOpen && layout.drawerTab === "terminal";
        update({ drawerOpen: !showing, drawerTab: "terminal" });
        return true;
      }
      case "hideActiveToolWindow":
        update({ drawerOpen: false });
        return true;
      case "hideAllToolWindows": {
        const anyOpen = layout.treeOpen || layout.drawerOpen || layout.sessionsOpen;
        update({ treeOpen: !anyOpen, drawerOpen: !anyOpen, sessionsOpen: !anyOpen });
        return true;
      }
      case "closeTab":
        if (active === null) return false;
        close(active);
        return true;
      case "previousTab":
        step(-1);
        return tabs.length > 1;
      case "nextTab":
        step(1);
        return tabs.length > 1;
      case "focusEditor":
        focusViewer();
        return true;
      case "focusNavigationBar":
        headerRef.current?.querySelector<HTMLElement>("button")?.focus();
        return true;
    }
  });

  const drawerHeight = `${Math.round(layout.drawerShare * 100)}%`;
  const pull = row.thread.pullRequests.find((link) => link.snapshot?.state === "open");
  const openAt = (path: string, line: number) => {
    open(path);
    setReveal({ path, line, nonce: Date.now() });
  };

  return (
    <>
      <WorkspacePageHeader electron={isElectron} className="relative gap-1 border-b bg-background">
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label={layout.sessionsOpen ? "Hide sessions" : "Show sessions"}
          aria-pressed={layout.sessionsOpen}
          onClick={onToggleSessions}
        >
          <PanelLeftIcon />
        </Button>
        <ContextHeader
          ref={headerRef}
          network={network}
          task={task}
          session={row}
          repo={repoOf(worktree, active)}
          file={active}
          networkPicks={picks.networks}
          taskPicks={picks.tasks}
          sessionPicks={picks.sessions}
          filePicks={tabs.map((path) => ({
            key: path,
            label: path,
            onPick: () => setActive(path),
          }))}
          onRevealRepo={() => update({ treeOpen: true })}
          extra={
            <>
              {row.ticket === null ? null : (
                <Button
                  size="xs"
                  variant="ghost"
                  render={<Link to="/tickets" search={{ ticket: row.ticket }} />}
                >
                  {row.ticket}
                </Button>
              )}
              {pull === undefined || row.pullRequest === null ? null : (
                <Button
                  size="xs"
                  variant="ghost"
                  render={<a href={pull.url} target="_blank" rel="noreferrer" />}
                >
                  {row.pullRequest}
                </Button>
              )}
            </>
          }
        />
      </WorkspacePageHeader>
      <div className="flex min-h-0 flex-1">
        {layout.sessionsOpen ? (
          <>
            <div className="flex min-h-0 shrink-0 flex-col" style={{ width: layout.sessionsWidth }}>
              {sessionsColumn}
            </div>
            <Splitter
              orientation="vertical"
              label="Resize sessions"
              value={layout.sessionsWidth}
              min={SESSIONS_WIDTH.min}
              max={SESSIONS_WIDTH.max}
              onMove={(delta) => update({ sessionsWidth: layout.sessionsWidth + delta })}
            />
          </>
        ) : null}
        {layout.treeOpen ? (
          <>
            <div
              data-ide-region="tree"
              className="flex min-h-0 shrink-0 flex-col border-l"
              style={{ width: layout.treeWidth }}
            >
              <WorktreeTree
                environmentId={row.thread.environmentId}
                folder={folder}
                worktree={worktree}
                changedOnly={layout.changedOnly}
                onChangedOnly={(changedOnly) => update({ changedOnly })}
                selectedPath={active}
                onOpenFile={open}
              />
            </div>
            <Splitter
              orientation="vertical"
              label="Resize files"
              value={layout.treeWidth}
              min={TREE_WIDTH.min}
              max={TREE_WIDTH.max}
              onMove={(delta) => update({ treeWidth: layout.treeWidth + delta })}
            />
          </>
        ) : null}
        <div ref={columnRef} className="flex min-h-0 min-w-0 flex-1 flex-col border-l">
          <div ref={viewerRef} tabIndex={-1} className="flex min-h-0 flex-1 flex-col outline-none">
            <FileViewer
              environmentId={row.thread.environmentId}
              folder={folder}
              tabs={tabs}
              active={active}
              changes={changes}
              worktree={worktree}
              corrections={corrections}
              pull={
                pull === undefined ? null : { repository: pull.repository, number: pull.number }
              }
              reveal={reveal}
              onSelect={setActive}
              onClose={close}
              onOpenAt={openAt}
            />
          </div>
          {layout.drawerOpen ? (
            <Splitter
              orientation="horizontal"
              label="Resize the drawer"
              value={Math.round(layout.drawerShare * 100)}
              min={DRAWER_SHARE.min * 100}
              max={DRAWER_SHARE.max * 100}
              onMove={(delta) => {
                const height = columnRef.current?.clientHeight ?? 0;
                if (height > 0) update({ drawerShare: layout.drawerShare - delta / height });
              }}
            />
          ) : null}
          <div
            className="shrink-0"
            style={{ height: layout.drawerOpen ? drawerHeight : undefined }}
          >
            <IdeDrawer
              threadRef={threadRef}
              tab={layout.drawerTab}
              open={layout.drawerOpen}
              onTab={(drawerTab) => update({ drawerTab })}
              onToggle={() => update({ drawerOpen: !layout.drawerOpen })}
            />
          </div>
        </div>
      </div>
      <GoToFileDialog
        open={finder !== null}
        onOpenChange={(next) => setFinder(next ? finder : null)}
        environmentId={row.thread.environmentId}
        folder={folder}
        recent={tabs.toReversed()}
        title={finder === "recentFiles" ? "Recent files" : "Go to file"}
        onPick={(path) => {
          open(path);
          focusViewer();
        }}
      />
    </>
  );
}

function NoSession({ sessionsColumn }: { readonly sessionsColumn: ReactNode }) {
  return (
    <>
      <WorkspacePageHeader electron={isElectron} className="relative border-b bg-background">
        <WorkspaceBreadcrumb ariaLabel="IDE breadcrumb">
          <WorkspaceBreadcrumbItem current>
            <h1 className="truncate">IDE</h1>
          </WorkspaceBreadcrumbItem>
        </WorkspaceBreadcrumb>
      </WorkspacePageHeader>
      <div className="flex min-h-0 flex-1">
        <div className="flex min-h-0 w-72 shrink-0 flex-col border-r">{sessionsColumn}</div>
        <Empty className="flex-1">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <PanelsTopLeftIcon />
            </EmptyMedia>
            <EmptyTitle>Pick a session</EmptyTitle>
            <EmptyDescription>
              Its files, changes, chat and terminal open here. A new chat shows in the list once you
              send its first message.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      </div>
    </>
  );
}

function IdeContent() {
  const navigate = useNavigate();
  const search = useIdeSearch();
  const threads = useVisibleThreadShells();
  const projects = useProjects();
  const signedIn = useCodeitorisStatusStore((state) => state.status?.account.state === "signed-in");
  const viewerId = useCodeitorisStatusStore((state) =>
    state.status?.account.state === "signed-in"
      ? (state.status.account.session?.member.id ?? null)
      : null,
  );
  const board = useBoardStore((state) => state.board);
  const loadBoard = useBoardStore((state) => state.load);
  const boardVersion = useBoardStore((state) => state.loadedAt);
  const now = useNow();
  const { layout, update } = useIdeLayout();
  const draftOpener = useOpenSessionDraft();

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reads the board when the page opens, in case the sidebar's stream has not delivered it yet.
  useEffect(() => {
    if (signedIn && useBoardStore.getState().board === null) void loadBoard();
  }, [signedIn, loadBoard]);

  const sessionsKey = signedIn
    ? `${boardVersion ?? ""}\n${board?.mine.map((task) => task.lastActivityAt).join(",") ?? ""}`
    : "";
  const { state: sessionsState } = useBackendData(sessionsKey, loadSessions);
  const backendSessions = sessionsState.kind === "loaded" ? sessionsState.data : NO_SESSIONS;
  const unread = useUnread(board, backendSessions);

  const projectTitles = new Map(
    projects.map((project) => [`${project.environmentId}:${project.id}`, project.title]),
  );
  const projectRoots = new Map(
    projects.map((project) => [`${project.environmentId}:${project.id}`, project.workspaceRoot]),
  );
  const projectKey = (thread: EnvironmentThreadShell) =>
    `${thread.environmentId}:${thread.projectId}`;
  const inputs = {
    threads,
    threadKey: (thread: EnvironmentThreadShell) =>
      scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id)),
    projectTitle: (thread: EnvironmentThreadShell) =>
      projectTitles.get(projectKey(thread)) ?? "Other",
    sessions: sessionsByThread(backendSessions),
    board,
    unread: ({ backend }: { readonly backend: AgentSessionView | null }) =>
      backend === null ? 0 : unread.count(backend.id),
  };
  const rows = sessionRows(inputs);
  const groups = groupSessions(rows, inputs, layout.grouping, viewerId);
  const byNetwork =
    layout.grouping === "network" ? groups : groupSessions(rows, inputs, "network", viewerId);

  const selected =
    rows.find(
      (row) => row.thread.environmentId === search.env && row.thread.id === search.thread,
    ) ?? null;

  const select = (row: SessionRow) => {
    if (row.backend !== null) unread.markOpened(row.backend.id);
    void navigate({
      to: "/ide",
      search: { env: row.thread.environmentId, thread: row.thread.id },
    });
  };

  const join = async (task: TaskRowView) => {
    const problem = await draftOpener.open(taskRepos(task), joinPrompt(task));
    if (problem !== null) {
      toastManager.add({
        type: "error",
        title: `Could not join ${task.title}`,
        description: problem,
      });
    }
  };

  const loadNote =
    signedIn && sessionsState.kind === "failed"
      ? `Tasks are missing: ${sessionsState.message}`
      : null;

  const elsewhere = draftsElsewhere(
    backendSessions,
    new Set(rows.flatMap((row) => (row.backend === null ? [] : [row.backend.id]))),
  );
  const openDraft = elsewhere.find((session) => session.id === search.reviewDraft) ?? null;

  const sessionsColumn = (
    <>
      <SessionList
        groups={groups}
        team={teamTasks(board)}
        selectedKey={selected?.key ?? null}
        grouping={layout.grouping}
        now={now}
        loadNote={loadNote}
        onGrouping={(grouping) => update({ grouping })}
        onSelect={select}
        onOpenTask={(taskId) => void navigate({ to: "/board", search: { task: taskId } })}
        onJoin={join}
      />
      <OtherMachineDrafts
        sessions={elsewhere}
        selectedId={openDraft?.id ?? null}
        onOpen={(session) => void navigate({ to: "/ide", search: { reviewDraft: session.id } })}
      />
    </>
  );

  if (openDraft !== null) {
    return (
      <DraftWorkspace key={openDraft.id} session={openDraft} sessionsColumn={sessionsColumn} />
    );
  }
  if (selected === null) return <NoSession sessionsColumn={sessionsColumn} />;

  const task = findTaskIn(board, selected.backend?.taskId);
  const networkGroup = byNetwork.find((group) =>
    group.blocks.some((block) => block.rows.some((row) => row.key === selected.key)),
  );
  const folder =
    selected.thread.worktreePath ?? projectRoots.get(projectKey(selected.thread)) ?? null;
  if (folder === null) return <NoSession sessionsColumn={sessionsColumn} />;

  return (
    <SessionWorkspace
      key={selected.key}
      row={selected}
      folder={folder}
      task={task}
      network={networkGroup?.label ?? inputs.projectTitle(selected.thread)}
      picks={picksFrom(byNetwork, select)}
      sessionsColumn={sessionsColumn}
      onToggleSessions={() => update({ sessionsOpen: !layout.sessionsOpen })}
    />
  );
}

/** The session the URL names. `env` can come without `thread`. */
interface IdeSearch {
  readonly env?: string;
  readonly thread?: string;
  readonly reviewDraft?: string;
}

const text = (value: unknown) => (typeof value === "string" && value !== "" ? value : undefined);

// Read from the location, so the fallback knows the session even before the route has matched.
const useIdeSearch = (): IdeSearch => {
  const search = useLocation({ select: (location) => location.search }) as Record<string, unknown>;
  const env = text(search.env);
  const thread = text(search.thread);
  const reviewDraft = text(search.reviewDraft);
  return {
    ...(env === undefined ? {} : { env }),
    ...(thread === undefined ? {} : { thread }),
    ...(reviewDraft === undefined ? {} : { reviewDraft }),
  };
};

/** Leaves a failed IDE page for the chat view: the session's chat, or the start page. */
function SwitchToChatView({ search }: { readonly search: IdeSearch }) {
  const navigate = useNavigate();
  const left = useRef(false);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- leaves the crashed page for the chat view once, as soon as the fallback shows.
  useEffect(() => {
    if (left.current) return;
    left.current = true;
    const chat =
      search.env !== undefined && search.thread !== undefined
        ? `/${encodeURIComponent(search.env)}/${encodeURIComponent(search.thread)}`
        : "/";
    void navigate({ href: chat, replace: true });
  }, [navigate, search.env, search.thread]);
  return (
    <Empty className="flex-1">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <PanelsTopLeftIcon />
        </EmptyMedia>
        <EmptyTitle>The IDE page hit a problem</EmptyTitle>
        <EmptyDescription>Your sessions are fine. Opening the chat view instead.</EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}

/**
 * The IDE page: sessions, the session's files with its changes marked, the open file, and a
 * drawer with the session's chat, terminal and TestPilot view. A render failure switches to the
 * chat view.
 */
export function IdePage() {
  const search = useIdeSearch();
  return (
    <SidebarInset
      {...workspaceAreaProps("ide", 1)}
      className="h-dvh min-h-0 overflow-hidden overscroll-y-none"
    >
      <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-background">
        <RenderErrorBoundary fallback={<SwitchToChatView search={search} />}>
          <IdeContent />
          <TestPilotPopoutHost />
        </RenderErrorBoundary>
      </div>
    </SidebarInset>
  );
}
