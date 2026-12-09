/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { AgentSessionView } from "@conditoris/client/board";
import type { DraftFile } from "@conditoris/client/corrections";
import { FileCheckIcon } from "lucide-react";
import { type ReactNode, useState } from "react";

import { Button } from "~/components/ui/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "~/components/ui/empty";
import { Spinner } from "~/components/ui/spinner";
import { Textarea } from "~/components/ui/textarea";
import { WorkspaceBreadcrumb, WorkspaceBreadcrumbItem } from "~/components/WorkspaceBreadcrumb";
import { WorkspacePageHeader } from "~/components/WorkspacePageHeader";
import { isElectron } from "~/env";
import { usePrimaryEnvironmentId } from "~/state/environments";

import { codeitorisApi } from "../codeitorisApi";
import type { Reveal } from "../ide/FilePane";
import { FileViewer } from "../ide/FileViewer";
import { useWorktree } from "../ide/useWorktree";
import { changesByPath } from "../ide/worktreeModel";
import { useBackendData } from "../useBackendData";
import { correctionsApi } from "./correctionsApi";
import { ReviewPopover } from "./ReviewPopover";
import { type Corrections, useCorrections } from "./useCorrections";

const loadFolders = () => codeitorisApi.folderRepos();
const loadRepo = (sessionId: string) =>
  correctionsApi.draft(sessionId).then((draft) => draft.files[0]?.repo ?? null);

const sessionTitle = (session: AgentSessionView) =>
  session.summary?.trim() || session.workingDirectory?.split(/[\\/]/).at(-1) || "Untitled session";

/** A correction's note, which stays readable and editable without the code. */
function NoteItem({
  file,
  correction,
  corrections,
}: {
  readonly file: DraftFile;
  readonly correction: DraftFile["corrections"][number];
  readonly corrections: Corrections;
}) {
  const [editing, setEditing] = useState(false);
  const [note, setNote] = useState(correction.note);
  const lines =
    correction.startLine === correction.endLine
      ? `line ${correction.startLine}`
      : `lines ${correction.startLine} to ${correction.endLine}`;
  return (
    <li className="flex flex-col gap-2 py-3">
      <div className="flex items-center gap-2 text-sm">
        <span className="min-w-0 flex-1 truncate font-medium">
          {file.path}, {lines}
        </span>
        {corrections.sent ? null : (
          <>
            <Button size="xs" variant="ghost" onClick={() => setEditing(!editing)}>
              {editing ? "Done" : "Edit note"}
            </Button>
            <Button
              size="xs"
              variant="ghost"
              onClick={() => corrections.remove(file.path, correction.id)}
            >
              Drop
            </Button>
          </>
        )}
      </div>
      {editing ? (
        <Textarea
          aria-label={`Note on ${file.path}, ${lines}`}
          value={note}
          onChange={(event) => {
            setNote(event.target.value);
            corrections.edit(file.path, correction.id, {
              kind: correction.kind,
              note: event.target.value,
              mockup: correction.mockup,
            });
          }}
        />
      ) : (
        <p className="whitespace-pre-wrap text-sm text-muted-foreground">
          {correction.kind === "delete" ? "Delete. " : ""}
          {correction.note}
        </p>
      )}
      {correction.mockup === null ? null : (
        <pre className="overflow-x-auto rounded-md bg-muted px-3 py-2 font-mono text-xs">
          {correction.mockup}
        </pre>
      )}
    </li>
  );
}

/** The draft's notes alone, for a machine without the repository checked out. */
function NotesOnly({ corrections }: { readonly corrections: Corrections }) {
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-6 py-4">
      <h2 className="text-sm font-medium">Code not available on this machine</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        The repository isn't checked out here, so the notes show without their code. You can still
        edit and send them.
      </p>
      <ul className="mt-2 divide-y">
        {corrections.files.flatMap((file) =>
          file.corrections.map((correction) => (
            <NoteItem
              key={correction.id}
              file={file}
              correction={correction}
              corrections={corrections}
            />
          )),
        )}
      </ul>
    </div>
  );
}

function DraftFiles({
  corrections,
  folder,
  onOpen,
}: {
  readonly corrections: Corrections;
  readonly folder: string;
  readonly onOpen: (path: string, line: number) => void;
}) {
  return (
    <nav aria-label="Files in the draft" className="flex min-h-0 w-64 shrink-0 flex-col border-l">
      <div className="flex h-9 shrink-0 items-center border-b px-3 text-xs font-medium">
        Files in the draft
      </div>
      <p className="px-3 py-2 text-xs break-all text-muted-foreground">From {folder}</p>
      <ul className="min-h-0 flex-1 overflow-y-auto">
        {corrections.files.map((file) => {
          const placed = corrections.placedFile(file.path);
          const missing = placed !== undefined && !placed.available;
          return (
            <li key={file.path}>
              <button
                type="button"
                disabled={missing}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset disabled:text-muted-foreground"
                onClick={() => onOpen(file.path, file.corrections[0]?.startLine ?? 1)}
              >
                <span className="min-w-0 flex-1 truncate">{file.path}</span>
                <span className="text-xs text-muted-foreground">
                  {missing ? "not here" : file.corrections.length}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

function DraftBody({
  session,
  folder,
}: {
  readonly session: AgentSessionView;
  readonly folder: string | null;
}) {
  const environmentId = usePrimaryEnvironmentId();
  const worktreeState = useWorktree(folder);
  const worktree = worktreeState.kind === "loaded" ? worktreeState.data : null;
  const changes = changesByPath(worktree);
  const corrections = useCorrections({ sessionId: session.id, folder, worktree, changes });
  const [tabs, setTabs] = useState<ReadonlyArray<string>>([]);
  const [active, setActive] = useState<string | null>(null);
  const [reveal, setReveal] = useState<Reveal | null>(null);

  const open = (path: string, line: number) => {
    setTabs((current) => (current.includes(path) ? current : [...current, path]));
    setActive(path);
    setReveal({ path, line, nonce: Date.now() });
  };
  const close = (path: string) => {
    const rest = tabs.filter((tab) => tab !== path);
    setTabs(rest);
    if (active === path) setActive(rest.at(-1) ?? null);
  };

  if (corrections.loading) {
    return (
      <div
        role="status"
        aria-label="Loading the draft"
        className="flex flex-1 items-center justify-center"
      >
        <Spinner />
      </div>
    );
  }
  if (corrections.files.length === 0 && !corrections.sent) {
    return (
      <Empty className="flex-1">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <FileCheckIcon />
          </EmptyMedia>
          <EmptyTitle>Nothing left in this draft</EmptyTitle>
          <EmptyDescription>
            {corrections.loadError ?? "It was sent or emptied on another machine."}
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }
  if (folder === null || environmentId === null) {
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex h-9 shrink-0 items-center justify-end border-b px-2">
          <ReviewPopover
            corrections={corrections}
            worktree={null}
            pull={null}
            canPlace={() => false}
            onOpen={() => undefined}
            onPlace={() => undefined}
          />
        </div>
        <NotesOnly corrections={corrections} />
      </div>
    );
  }
  return (
    <div className="flex min-h-0 flex-1">
      <DraftFiles corrections={corrections} folder={folder} onOpen={open} />
      <div className="flex min-h-0 min-w-0 flex-1 flex-col border-l">
        <FileViewer
          environmentId={environmentId}
          folder={folder}
          tabs={tabs}
          active={active}
          changes={changes}
          worktree={worktree}
          corrections={corrections}
          pull={null}
          reveal={reveal}
          onSelect={setActive}
          onClose={close}
          onOpenAt={open}
        />
      </div>
    </div>
  );
}

/**
 * A review draft for one of the person's sessions on another machine. Its corrections are placed
 * in this machine's checkout of the same repository; without one, the notes show on their own.
 * Sending delivers it to the session's own machine.
 */
export function DraftWorkspace({
  session,
  sessionsColumn,
}: {
  readonly session: AgentSessionView;
  readonly sessionsColumn: ReactNode;
}) {
  const { state: folders } = useBackendData("folders", loadFolders);
  const { state: repo } = useBackendData(session.id, loadRepo);
  const loading = folders.kind === "loading" || repo.kind === "loading";
  const repoName = repo.kind === "loaded" ? repo.data : null;
  const folder =
    folders.kind === "loaded"
      ? (folders.data.find((entry) => entry.name === repoName)?.folder ?? null)
      : null;
  return (
    <>
      <WorkspacePageHeader electron={isElectron} className="relative border-b bg-background">
        <WorkspaceBreadcrumb ariaLabel="IDE breadcrumb">
          <WorkspaceBreadcrumbItem>IDE</WorkspaceBreadcrumbItem>
          <WorkspaceBreadcrumbItem current>
            <h1 className="truncate">
              Review draft for {sessionTitle(session)}, on {session.device}
            </h1>
          </WorkspaceBreadcrumbItem>
        </WorkspaceBreadcrumb>
      </WorkspacePageHeader>
      <div className="flex min-h-0 flex-1">
        <div className="flex min-h-0 w-72 shrink-0 flex-col">{sessionsColumn}</div>
        {loading ? (
          <div
            role="status"
            aria-label="Loading the draft"
            className="flex flex-1 items-center justify-center border-l"
          >
            <Spinner />
          </div>
        ) : (
          <DraftBody key={folder ?? "none"} session={session} folder={folder} />
        )}
      </div>
    </>
  );
}
