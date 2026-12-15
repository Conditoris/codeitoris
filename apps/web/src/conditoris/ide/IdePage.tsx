/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { AgentSessionView, TaskRowView } from "@conditoris/client/board";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { OrchestrationV2ThreadShell } from "@t3tools/contracts";
import { Link, useNavigate } from "@tanstack/react-router";
import { PanelsTopLeftIcon } from "lucide-react";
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
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { SidebarInset, useSidebar } from "~/components/ui/sidebar";
import { WorkspaceBreadcrumb, WorkspaceBreadcrumbItem } from "~/components/WorkspaceBreadcrumb";
import { WorkspacePageHeader } from "~/components/WorkspacePageHeader";
import { isElectron } from "~/env";
import { workspaceAreaProps } from "~/lib/workspaceFocus";
import {
  useDescendantSubagentShells,
  useProjects,
  useQuietThreadProjection,
  useVisibleThreadShells,
} from "~/state/entities";

import { boardApi } from "../board/boardApi";
import { useBoardStore } from "../board/boardStore";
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
import { DRAWER_SHARE, TREE_WIDTH, useIdeLayout } from "./ideLayout";
import { IDE_PATH, type IdeSearch, useIdeSearch } from "./ideThread";
import {
  agentPicks,
  findTaskIn,
  groupSessions,
  liveSubagents,
  openedSession,
  type SessionGroup,
  type SessionRow,
  sessionRows,
  sessionsByThread,
  shownThread,
  subagentTitle,
} from "./sessionModel";
import { Splitter } from "./Splitter";
import { useIdeKeymap } from "./useIdeKeymap";
import { useWorktree } from "./useWorktree";
import { WorktreeTree } from "./WorktreeTree";
import { changesByPath, repoOf } from "./worktreeModel";

const NO_SESSIONS: ReadonlyArray<AgentSessionView> = [];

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

interface WorkspaceProps {
  readonly row: SessionRow;
  /** The session's own thread, or one of its subagents' threads. */
  readonly thread: EnvironmentThreadShell;
  readonly folder: string;
  readonly task: TaskRowView | null;
  readonly network: string;
  readonly picks: ReturnType<typeof picksFrom>;
  readonly subagents: ReadonlyArray<OrchestrationV2ThreadShell>;
  readonly drafts: ReactNode;
  readonly loadNote: string | null;
}

/**
 * One thread's header, tree, open files and drawer. Keyed by thread, so tabs belong to it. A
 * subagent's thread shows its own folder and chat under the session that started it.
 */
function SessionWorkspace({
  row,
  thread,
  folder,
  task,
  network,
  picks,
  subagents,
  drafts,
  loadNote,
}: WorkspaceProps) {
  const navigate = useNavigate();
  const sidebar = useSidebar();
  const { layout, update, resize } = useIdeLayout();
  const agent = thread.id === row.thread.id ? null : thread;
  const worktreeState = useWorktree(folder);
  const worktree = worktreeState.kind === "loaded" ? worktreeState.data : null;
  const changes = changesByPath(worktree);
  const [tabs, setTabs] = useState<ReadonlyArray<string>>([]);
  const [active, setActive] = useState<string | null>(null);
  const [finder, setFinder] = useState<"goToFile" | "recentFiles" | null>(null);
  const [reveal, setReveal] = useState<Reveal | null>(null);
  const corrections = useCorrections({
    // Notes go to the session's agent, so a subagent's checkout takes none.
    sessionId: agent === null ? (row.backend?.id ?? null) : null,
    folder,
    worktree,
    changes,
  });
  const headerRef = useRef<HTMLDivElement>(null);
  const viewerRef = useRef<HTMLDivElement>(null);
  const columnRef = useRef<HTMLDivElement>(null);
  const threadRef = scopeThreadRef(thread.environmentId, thread.id);
  const openThread = (threadId: string) =>
    void navigate({ to: IDE_PATH, search: { env: thread.environmentId, thread: threadId } });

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
        const anyOpen = layout.treeOpen || layout.drawerOpen || sidebar.open;
        update({ treeOpen: !anyOpen, drawerOpen: !anyOpen });
        sidebar.setOpen(!anyOpen);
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
          agent={agent === null ? null : subagentTitle(agent)}
          agentPicks={agentPicks(row, agent !== null, subagents, openThread)}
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
              <WorktreeTree
                environmentId={thread.environmentId}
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
              onMove={(delta) => resize("treeWidth", delta)}
            />
          </>
        ) : null}
        <div ref={columnRef} className="flex min-h-0 min-w-0 flex-1 flex-col border-l">
          <div ref={viewerRef} tabIndex={-1} className="flex min-h-0 flex-1 flex-col outline-none">
            <FileViewer
              environmentId={thread.environmentId}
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

function NoSession({
  drafts,
  loadNote,
}: {
  readonly drafts: ReactNode;
  readonly loadNote: string | null;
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
        <Empty className="flex-1">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <PanelsTopLeftIcon />
            </EmptyMedia>
            <EmptyTitle>Pick a session</EmptyTitle>
            <EmptyDescription>
              Pick one in the sidebar and its files, changes, chat and terminal open here.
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
  const board = useBoardStore((state) => state.board);
  const loadBoard = useBoardStore((state) => state.load);
  const boardVersion = useBoardStore((state) => state.loadedAt);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reads the board when the page opens, in case the sidebar's stream has not delivered it yet.
  useEffect(() => {
    if (signedIn && useBoardStore.getState().board === null) void loadBoard();
  }, [signedIn, loadBoard]);

  const sessionsKey = signedIn
    ? `${boardVersion ?? ""}\n${board?.mine.map((task) => task.lastActivityAt).join(",") ?? ""}`
    : "";
  const { state: sessionsState } = useBackendData(sessionsKey, loadSessions);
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

  const select = (row: SessionRow) =>
    void navigate({
      to: IDE_PATH,
      search: { env: row.thread.environmentId, thread: row.thread.id },
    });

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
  const sessionRef =
    opened === null ? null : scopeThreadRef(opened.row.thread.environmentId, opened.row.thread.id);
  const subagents = liveSubagents(
    useDescendantSubagentShells(sessionRef),
    useQuietThreadProjection(sessionRef)?.projection ?? null,
  );

  if (openDraft !== null) {
    return <DraftWorkspace key={openDraft.id} session={openDraft} drafts={drafts} />;
  }
  if (opened === null) return <NoSession drafts={drafts} loadNote={loadNote} />;

  const { row } = opened;
  const thread = shownThread(opened, subagents);
  const folder = thread.worktreePath ?? projectRoots.get(projectKey(thread)) ?? null;
  if (folder === null) return <NoSession drafts={drafts} loadNote={loadNote} />;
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
      subagents={subagents}
      drafts={drafts}
      loadNote={loadNote}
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
 * The IDE page for the session picked in the sidebar: its files with their changes marked, the
 * open file, and a drawer with the session's chat, terminal and TestPilot view. A render failure
 * switches to the chat view.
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
