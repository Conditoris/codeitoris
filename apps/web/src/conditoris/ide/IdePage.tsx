/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { AgentSessionView, TaskRowView } from "@conditoris/client/board";
import { useAtomValue } from "@effect/atom-react";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { threadFamilyRead } from "@t3tools/client-runtime/state/threads";
import type {
  EnvironmentId,
  OrchestrationV2ThreadFamily,
  ScopedThreadRef,
  ThreadId,
} from "@t3tools/contracts";
import { Link, useNavigate } from "@tanstack/react-router";
import { AsyncResult, Atom } from "effect/reactivity";
import { PanelsTopLeftIcon } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";

import { RenderErrorBoundary } from "~/components/RenderErrorBoundary";
import { useOpenThreadFamily } from "~/components/ThreadRouteView";
import { Button } from "~/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "~/components/ui/empty";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { SidebarInset, useSidebar } from "~/components/ui/sidebar";
import { Spinner } from "~/components/ui/spinner";
import { WorkspaceBreadcrumb, WorkspaceBreadcrumbItem } from "~/components/WorkspaceBreadcrumb";
import { WorkspacePageHeader } from "~/components/WorkspacePageHeader";
import { isElectron } from "~/env";
import { openLinkedThreadRead } from "~/lib/sideChatPane";
import { workspaceAreaProps } from "~/lib/workspaceFocus";
import {
  useAllEnvironmentShellsBootstrapped,
  useProjects,
  useQuietThreadShells,
} from "~/state/entities";
import { threadFamilies } from "~/state/threads";
import { buildThreadRouteParams } from "~/threadRoutes";

import { boardApi } from "../board/boardApi";
import { useBoardStore } from "../board/boardStore";
import { useCodeitorisStatusStore } from "../codeitorisStatusStore";
import { messageOf, useBackendData } from "../useBackendData";
import { ContextHeader, type HeaderPick } from "./ContextHeader";
import { DraftWorkspace } from "../corrections/DraftWorkspace";
import { draftsElsewhere, OtherMachineDrafts } from "../corrections/OtherMachineDrafts";
import { useCorrections } from "../corrections/useCorrections";
import { FileViewer } from "./FileViewer";
import { GoToFileDialog } from "./GoToFileDialog";
import { TestPilotPopoutHost } from "../testpilot/TestPilotTab";
import { IdeAgentList } from "./IdeAgentList";
import { agentPicks, type IdeAgent, shownAgent, shownThread, targetThread } from "./ideAgents";
import { IdeDrawer } from "./IdeDrawer";
import { DRAWER_SHARE, TREE_WIDTH, useIdeLayout } from "./ideLayout";
import { IDE_PATH, type IdeSearch, useIdeSearch } from "./ideThread";
import { liveScope } from "./liveActivity";
import { LiveFiles } from "./LiveFiles";
import { openFileIn, useOpenTabs } from "./openTabs";
import {
  findTaskIn,
  groupSessions,
  openedSession,
  type SessionGroup,
  type SessionRow,
  sessionRows,
  sessionsByThread,
} from "./sessionModel";
import { CHAT_VIEW_STATE } from "./sessionView";
import { Splitter } from "./Splitter";
import { SubagentWork } from "./SubagentWork";
import { useIdeAgents } from "./useIdeAgents";
import { useIdeKeymap } from "./useIdeKeymap";
import { usePanelOnIdePage } from "./usePanelOnIdePage";
import type { LiveAgent } from "./useLiveActivity";
import { openThreadSession } from "./openSession";
import { useWorktree } from "./useWorktree";
import { WorktreeTree } from "./WorktreeTree";
import { branchChangesByPath, changesByPath, diffBaseOf, repoOf } from "./worktreeModel";

const NO_SESSIONS: ReadonlyArray<AgentSessionView> = [];
const NO_FAMILY_ATOM = Atom.make(
  AsyncResult.success<OrchestrationV2ThreadFamily, never>({ snapshotSequence: 0, threads: [] }),
);

const loadSessions = (key: string) =>
  key === "" ? Promise.resolve(NO_SESSIONS) : boardApi.sessions();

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

/** Opens a thread in upstream's chat view, which the thread route then leaves alone. */
function useOpenInChatView() {
  const navigate = useNavigate();
  return (ref: ScopedThreadRef) =>
    void navigate({
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams(ref),
      state: CHAT_VIEW_STATE,
    });
}

interface WorkspaceProps {
  readonly row: SessionRow;
  /** The session's own thread, or one of its subagents' threads. */
  readonly thread: EnvironmentThreadShell;
  readonly folder: string;
  readonly task: TaskRowView | null;
  readonly network: string;
  readonly picks: ReturnType<typeof picksFrom>;
  readonly agents: ReadonlyArray<IdeAgent>;
  readonly shown: IdeAgent;
  /** The shown agent and its subagents, for Live mode. */
  readonly liveAgents: ReadonlyArray<LiveAgent>;
  readonly onOpenAgent: (agent: IdeAgent) => void;
  readonly drafts: ReactNode;
  readonly loadNote: string | null;
  /** Registers a thread's backend session. Null while signed out. */
  readonly onOpenSession: ((thread: string, folder: string) => Promise<string | null>) | null;
}

/**
 * One thread's header, agents, tree, open files and drawer. Keyed by thread, so the drawer and
 * corrections belong to it. A subagent's thread shows its own folder and chat under the session
 * that started it; a subagent without a thread shows its work in place of the files.
 */
function SessionWorkspace({
  row,
  thread,
  folder,
  task,
  network,
  picks,
  agents,
  shown,
  liveAgents,
  onOpenAgent,
  drafts,
  loadNote,
  onOpenSession,
}: WorkspaceProps) {
  const navigate = useNavigate();
  const openInChatView = useOpenInChatView();
  const sidebar = useSidebar();
  const { layout, update, resize } = useIdeLayout();
  const isSession =
    thread.id === row.thread.id && thread.environmentId === row.thread.environmentId;
  const worktreeState = useWorktree(folder);
  const worktree = worktreeState.kind === "loaded" ? worktreeState.data : null;
  const worktreeError = worktreeState.kind === "failed" ? worktreeState.message : null;
  const changes = changesByPath(worktree);
  const threadRef = scopeThreadRef(thread.environmentId, thread.id);
  const sessionRef = scopeThreadRef(row.thread.environmentId, row.thread.id);
  const threadKey = scopedThreadKey(threadRef);
  usePanelOnIdePage(
    threadRef,
    (ref) =>
      void navigate({ to: IDE_PATH, search: { env: ref.environmentId, thread: ref.threadId } }),
    openInChatView,
  );
  const [{ tabs, active, reveal = null }, setOpenTabs] = useOpenTabs(threadKey);
  const [finder, setFinder] = useState<"goToFile" | "recentFiles" | null>(null);
  const corrections = useCorrections({
    // Notes go to the session's agent, so a subagent's checkout takes none.
    sessionId: isSession ? (row.backend?.id ?? null) : null,
    folder,
    worktree,
    changes,
    // A thread whose agent started before this machine signed in has no session yet.
    connect:
      isSession && row.backend === null && onOpenSession !== null
        ? () => onOpenSession(row.thread.id, folder)
        : null,
  });
  const headerRef = useRef<HTMLDivElement>(null);
  const viewerRef = useRef<HTMLDivElement>(null);
  const columnRef = useRef<HTMLDivElement>(null);
  const work = shown.target.kind === "work" ? shown.target.work : null;
  const showFiles = () =>
    void navigate({ to: IDE_PATH, search: { env: thread.environmentId, thread: thread.id } });

  const setActive = (path: string) => {
    if (work !== null) showFiles();
    setOpenTabs((current) => ({ ...current, active: path }));
  };
  const open = (path: string) => {
    if (work !== null) showFiles();
    openFileIn(threadKey, path);
  };
  const close = (path: string) =>
    setOpenTabs((current) => {
      const index = current.tabs.indexOf(path);
      const rest = current.tabs.filter((tab) => tab !== path);
      return {
        tabs: rest,
        active:
          current.active === path
            ? (rest[Math.min(index, rest.length - 1)] ?? null)
            : current.active,
      };
    });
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
        const anyOpen = layout.treeOpen || layout.drawerOpen || sidebar.open;
        update({ treeOpen: !anyOpen, drawerOpen: !anyOpen });
        sidebar.setOpen(!anyOpen);
        return true;
      }
      case "closeTab":
        if (work !== null) {
          showFiles();
          return true;
        }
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

  const openAgentAt = (agent: IdeAgent, path: string | null) => {
    if (agent.key === shown.key) {
      if (path !== null) open(path);
      return;
    }
    const ref = targetThread(agent.target);
    if (path !== null && ref !== null) {
      openFileIn(scopedThreadKey(scopeThreadRef(ref.environmentId, ref.threadId)), path);
    }
    onOpenAgent(agent);
  };

  const drawerHeight = `${Math.round(layout.drawerShare * 100)}%`;
  const pull = row.thread.pullRequests.find((link) => link.snapshot?.state === "open");
  const openAt = (path: string, line: number) => {
    if (work !== null) showFiles();
    openFileIn(threadKey, path, line);
  };

  return (
    <>
      <WorkspacePageHeader electron={isElectron} className="relative gap-1 border-b bg-background">
        <ContextHeader
          ref={headerRef}
          network={network}
          task={task}
          session={row}
          repo={repoOf(worktree, active)}
          file={work === null ? active : null}
          networkPicks={picks.networks}
          taskPicks={picks.tasks}
          sessionPicks={picks.sessions}
          agent={shown.depth === 0 ? null : shown.title}
          agentPicks={agentPicks(agents, onOpenAgent)}
          filePicks={tabs.map((path) => ({
            key: path,
            label: path,
            onPick: () => setActive(path),
          }))}
          onRevealRepo={() => update({ treeOpen: true })}
          extra={
            <>
              <LoadNote note={loadNote} />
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
              <Button size="xs" variant="ghost" onClick={() => openInChatView(threadRef)}>
                Chat view
              </Button>
            </>
          }
        />
      </WorkspacePageHeader>
      <div className="flex min-h-0 flex-1">
        {drafts}
        {layout.treeOpen ? (
          <>
            <div
              data-ide-region="tree"
              className="flex min-h-0 shrink-0 flex-col border-l"
              style={{ width: layout.treeWidth }}
            >
              {agents.length > 1 ? (
                <IdeAgentList
                  agents={agents}
                  shownKey={shown.key}
                  expanded={layout.agentsOpen !== false}
                  onExpanded={(agentsOpen) => update({ agentsOpen })}
                  onOpen={onOpenAgent}
                />
              ) : null}
              {layout.treeMode === "live" ? (
                <LiveFiles
                  agents={liveAgents}
                  shownFolder={folder}
                  environmentId={thread.environmentId}
                  worktree={worktree}
                  worktreeError={worktreeError}
                  mode={layout.treeMode}
                  onMode={(treeMode) => update({ treeMode })}
                  selectedPath={active}
                  onOpenFile={open}
                  onOpenAgent={openAgentAt}
                />
              ) : (
                <WorktreeTree
                  environmentId={thread.environmentId}
                  folder={folder}
                  worktree={worktree}
                  worktreeError={worktreeError}
                  mode={layout.treeMode}
                  onMode={(treeMode) => update({ treeMode })}
                  live={null}
                  selectedPath={active}
                  onOpenFile={open}
                />
              )}
            </div>
            <Splitter
              orientation="vertical"
              label="Resize files"
              value={layout.treeWidth}
              min={TREE_WIDTH.min}
              max={TREE_WIDTH.max}
              onMove={(delta) => resize("treeWidth", delta)}
            />
          </>
        ) : null}
        <div ref={columnRef} className="flex min-h-0 min-w-0 flex-1 flex-col border-l">
          <div ref={viewerRef} tabIndex={-1} className="flex min-h-0 flex-1 flex-col outline-none">
            {work === null ? (
              <FileViewer
                environmentId={thread.environmentId}
                folder={folder}
                tabs={tabs}
                active={active}
                changes={branchChangesByPath(worktree)}
                diffBase={(path) => diffBaseOf(worktree, path)}
                worktree={worktree}
                corrections={corrections}
                pull={
                  pull === undefined ? null : { repository: pull.repository, number: pull.number }
                }
                reveal={reveal}
                editable
                onSelect={setActive}
                onClose={close}
                onOpenAt={openAt}
              />
            ) : (
              <SubagentWork
                agent={shown}
                work={work}
                sessionRef={sessionRef}
                folder={folder}
                onClose={showFiles}
              />
            )}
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
                if (height > 0) resize("drawerShare", -delta / height);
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
        environmentId={thread.environmentId}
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

/** Why tasks are missing, when the backend could not be read. */
function LoadNote({ note }: { readonly note: string | null }) {
  if (note === null) return null;
  return (
    <SharedTooltipTrigger
      side="bottom"
      label={note}
      render={<span role="status" className="max-w-56 truncate text-xs text-muted-foreground" />}
    >
      {note}
    </SharedTooltipTrigger>
  );
}

/** The IDE page with no session open: a header and a message in place of the workspace. */
function IdeNotice({
  drafts,
  loadNote,
  children,
}: {
  readonly drafts: ReactNode;
  readonly loadNote: string | null;
  readonly children: ReactNode;
}) {
  return (
    <>
      <WorkspacePageHeader electron={isElectron} className="relative border-b bg-background">
        <WorkspaceBreadcrumb ariaLabel="IDE breadcrumb">
          <WorkspaceBreadcrumbItem current>
            <h1 className="truncate">IDE</h1>
          </WorkspaceBreadcrumbItem>
        </WorkspaceBreadcrumb>
        <LoadNote note={loadNote} />
      </WorkspacePageHeader>
      <div className="flex min-h-0 flex-1">
        {drafts}
        <Empty className="flex-1">{children}</Empty>
      </div>
    </>
  );
}

function PickASession() {
  return (
    <EmptyHeader>
      <EmptyMedia variant="icon">
        <PanelsTopLeftIcon />
      </EmptyMedia>
      <EmptyTitle>Pick a session</EmptyTitle>
      <EmptyDescription>
        Pick one in the sidebar and its files, changes, chat and terminal open here.
      </EmptyDescription>
    </EmptyHeader>
  );
}

/** The URL names a thread the page cannot show: still loading, gone, or without a folder. */
function SessionMissing({
  threadRef,
  reason,
}: {
  readonly threadRef: ScopedThreadRef;
  readonly reason: "loading" | "missing" | "noFolder";
}) {
  const openInChatView = useOpenInChatView();
  if (reason === "loading") {
    return (
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <Spinner />
        </EmptyMedia>
        <EmptyTitle>Opening the session</EmptyTitle>
      </EmptyHeader>
    );
  }
  return (
    <>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <PanelsTopLeftIcon />
        </EmptyMedia>
        <EmptyTitle>
          {reason === "missing"
            ? "This session can't open here"
            : "This session has no folder here"}
        </EmptyTitle>
        <EmptyDescription>
          {reason === "missing"
            ? "It may be archived or deleted, or its environment isn't connected. The chat view may still show it."
            : "Its project isn't on this machine, so there are no files to show. The chat view still has its conversation."}
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button size="sm" variant="outline" onClick={() => openInChatView(threadRef)}>
          Open in the chat view
        </Button>
      </EmptyContent>
    </>
  );
}

const urlThreadRef = (search: IdeSearch) =>
  search.env === undefined || search.thread === undefined
    ? null
    : scopeThreadRef(search.env as EnvironmentId, search.thread as ThreadId);

function IdeContent() {
  const navigate = useNavigate();
  const search = useIdeSearch();
  // Quiet shells keep their identity through streamed text, so a running agent doesn't
  // re-render the page on every token.
  const threads = useQuietThreadShells();
  const bootstrapped = useAllEnvironmentShellsBootstrapped();
  const projects = useProjects();
  const signedIn = useCodeitorisStatusStore((state) => state.status?.account.state === "signed-in");
  const board = useBoardStore((state) => state.board);
  const loadBoard = useBoardStore((state) => state.load);
  const boardVersion = useBoardStore((state) => state.loadedAt);
  const urlRef = urlThreadRef(search);
  // The shell leaves idle subagents out. Their family read brings them, and the session's other
  // subagents, into the shell rows while the page shows one of them.
  useOpenThreadFamily(urlRef, true);
  const familyRead = threadFamilyRead(
    useAtomValue(
      urlRef === null
        ? NO_FAMILY_ATOM
        : threadFamilies.familyAtom(urlRef.environmentId, urlRef.threadId),
    ),
  );

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reads the board when the page opens, in case the sidebar's stream has not delivered it yet.
  useEffect(() => {
    if (signedIn && useBoardStore.getState().board === null) void loadBoard();
  }, [signedIn, loadBoard]);

  const sessionsKey = signedIn
    ? `${boardVersion ?? ""}\n${board?.mine.map((task) => task.lastActivityAt).join(",") ?? ""}`
    : "";
  const { state: sessionsState, reload: reloadSessions } = useBackendData(
    sessionsKey,
    loadSessions,
  );
  const openSession = (thread: string, folder: string) =>
    openThreadSession(thread, folder).then(
      () => reloadSessions().then(() => null),
      (cause: unknown) => messageOf(cause),
    );
  const backendSessions = sessionsState.kind === "loaded" ? sessionsState.data : NO_SESSIONS;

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
  };
  const rows = sessionRows(inputs);
  const byNetwork = groupSessions(rows, inputs);
  const opened = openedSession(inputs, rows, search.env, search.thread);
  const agents = useIdeAgents(opened?.row ?? null);

  const select = (row: SessionRow) =>
    void navigate({
      to: IDE_PATH,
      search: { env: row.thread.environmentId, thread: row.thread.id },
    });

  const openAgent = (agent: IdeAgent) => {
    if (opened === null) return;
    const session = opened.row.thread;
    const { target } = agent;
    if (target.kind === "work") {
      void navigate({
        to: IDE_PATH,
        search: { env: session.environmentId, thread: session.id, agent: agent.key },
      });
      return;
    }
    const ref =
      target.kind === "thread"
        ? { environmentId: target.environmentId, threadId: target.threadId }
        : { environmentId: target.remote.environmentId, threadId: target.remote.threadId };
    const loaded = threads.some(
      (thread) => thread.environmentId === ref.environmentId && thread.id === ref.threadId,
    );
    if (target.kind === "remote" && !loaded) {
      // Its environment isn't connected here, so only the link can read it.
      openLinkedThreadRead({
        panelRef: null,
        target: {
          viaEnvironmentId: session.environmentId,
          environmentId: target.remote.environmentId,
          threadId: target.remote.threadId,
          label: target.remote.label,
          title: agent.title,
        },
        intent: "main",
        navigate,
      });
      return;
    }
    void navigate({ to: IDE_PATH, search: { env: ref.environmentId, thread: ref.threadId } });
  };

  const elsewhere = draftsElsewhere(
    backendSessions,
    new Set(rows.flatMap((row) => (row.backend === null ? [] : [row.backend.id]))),
  );
  const openDraft = elsewhere.find((session) => session.id === search.reviewDraft) ?? null;

  const drafts = (
    <OtherMachineDrafts
      sessions={elsewhere}
      selectedId={openDraft?.id ?? null}
      onOpen={(session) => void navigate({ to: IDE_PATH, search: { reviewDraft: session.id } })}
    />
  );

  const loadNote =
    signedIn && sessionsState.kind === "failed"
      ? `Tasks are missing: ${sessionsState.message}`
      : null;

  if (openDraft !== null) {
    return <DraftWorkspace key={openDraft.id} session={openDraft} drafts={drafts} />;
  }
  if (opened === null) {
    return (
      <IdeNotice drafts={drafts} loadNote={loadNote}>
        {urlRef === null ? (
          <PickASession />
        ) : (
          <SessionMissing
            threadRef={urlRef}
            reason={!bootstrapped || familyRead === "pending" ? "loading" : "missing"}
          />
        )}
      </IdeNotice>
    );
  }

  const { row } = opened;
  const thread = shownThread(opened, agents);
  const folderOf = (shell: EnvironmentThreadShell) =>
    shell.worktreePath ?? projectRoots.get(projectKey(shell)) ?? null;
  const folder = folderOf(thread);
  if (folder === null) {
    return (
      <IdeNotice drafts={drafts} loadNote={loadNote}>
        <SessionMissing
          threadRef={scopeThreadRef(thread.environmentId, thread.id)}
          reason="noFolder"
        />
      </IdeNotice>
    );
  }
  const shown = shownAgent(agents, thread, search.agent);
  const liveAgents = liveScope(agents, shown.key).map((agent): LiveAgent => {
    const target = targetThread(agent.target);
    if (target === null) return { agent, ref: null, folder: folderOf(row.thread) };
    const shell = threads.find(
      (candidate) =>
        candidate.environmentId === target.environmentId && candidate.id === target.threadId,
    );
    return {
      agent,
      ref: scopeThreadRef(target.environmentId, target.threadId),
      folder: shell === undefined ? null : folderOf(shell),
    };
  });
  const networkGroup = byNetwork.find((group) =>
    group.blocks.some((block) => block.rows.some((candidate) => candidate.key === row.key)),
  );

  return (
    <SessionWorkspace
      key={inputs.threadKey(thread)}
      row={row}
      thread={thread}
      folder={folder}
      task={findTaskIn(board, row.backend?.taskId)}
      network={networkGroup?.label ?? inputs.projectTitle(row.thread)}
      picks={picksFrom(byNetwork, select)}
      agents={agents}
      shown={shown}
      liveAgents={liveAgents}
      onOpenAgent={openAgent}
      drafts={drafts}
      loadNote={loadNote}
      onOpenSession={signedIn ? openSession : null}
    />
  );
}

/** Leaves a failed IDE page for the chat view: the session's chat, or the start page. */
function SwitchToChatView({ search }: { readonly search: IdeSearch }) {
  const navigate = useNavigate();
  const left = useRef(false);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- leaves the crashed page for the chat view once, as soon as the fallback shows.
  useEffect(() => {
    if (left.current) return;
    left.current = true;
    const ref = urlThreadRef(search);
    if (ref === null) {
      void navigate({ to: "/", replace: true });
      return;
    }
    // The state keeps the thread route from sending it straight back here.
    void navigate({
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams(ref),
      state: CHAT_VIEW_STATE,
      replace: true,
    });
  }, [navigate, search]);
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
 * The IDE page for the session picked in the sidebar: its agents, its files with their changes
 * marked, the open file, and a drawer with the shown agent's chat, terminal and TestPilot view.
 * A render failure switches to the chat view.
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
