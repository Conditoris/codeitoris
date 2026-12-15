/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { ProjectView } from "@conditoris/client/memory";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import { type ReactNode, useState } from "react";

import { Button } from "~/components/ui/button";
import { Spinner } from "~/components/ui/spinner";
import { usePrimaryEnvironmentId } from "~/state/environments";
import { useProjects } from "~/state/entities";

import { codeitorisApi } from "../codeitorisApi";
import { useCodeitorisStatusStore } from "../codeitorisStatusStore";
import { StatusPill } from "../StatusPill";
import { messageOf, useBackendData } from "../useBackendData";
import { legacyProjects, repoFolders, serverProjectFor } from "./serverProjectsModel";
import { useServerProjectSetup } from "./useServerProjectSetup";
import { useServers } from "./useServers";

const loadFolderRepos = () => codeitorisApi.folderRepos();
const repositories = (count: number) => (count === 1 ? "1 repository" : `${count} repositories`);

interface Busy {
  readonly key: string;
  readonly step: string;
}

function Row({
  title,
  detail,
  pill,
  action,
  busy,
  error,
}: {
  readonly title: string;
  readonly detail: string;
  readonly pill: Parameters<typeof StatusPill>[0] | null;
  readonly action: {
    readonly label: string;
    readonly run: () => void;
    readonly disabled: boolean;
  } | null;
  readonly busy: string | null;
  readonly error: string | null;
}) {
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 border-t py-3.5 first:border-t-0">
      <div className="flex min-w-0 flex-col gap-0.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium text-sm">{title}</span>
          {pill === null ? null : <StatusPill {...pill} />}
        </div>
        <span className="truncate text-muted-foreground text-sm">{busy ?? detail}</span>
        {error === null ? null : (
          <span role="alert" className="text-destructive-foreground text-xs">
            {error}
          </span>
        )}
      </div>
      {action === null ? null : (
        <Button size="sm" variant="outline" disabled={action.disabled} onClick={action.run}>
          {busy === null ? null : <Spinner />}
          {action.label}
        </Button>
      )}
    </li>
  );
}

/**
 * The servers the member can work on, each one folder of repositories on this machine, and the
 * projects added as a single repository with an offer to move each into its server.
 */
export function ServerProjectsList({ heading = null }: { readonly heading?: ReactNode }) {
  const signedIn = useCodeitorisStatusStore((state) => state.status?.account.state === "signed-in");
  const servers = useServers(signedIn);
  const environmentId = usePrimaryEnvironmentId();
  const projects = useProjects().filter((project) => project.environmentId === environmentId);
  const folderData = useBackendData(null, loadFolderRepos);
  const folderRepos = folderData.state.kind === "loaded" ? folderData.state.data : [];
  const setup = useServerProjectSetup();
  const [busy, setBusy] = useState<Busy | null>(null);
  const [errors, setErrors] = useState<Readonly<Record<string, string>>>({});

  if (!signedIn || servers.length === 0) return null;

  const act = (key: string, work: (onStep: (step: string) => void) => Promise<unknown>) => {
    if (busy !== null) return;
    setBusy({ key, step: "Starting" });
    setErrors((current) =>
      Object.fromEntries(Object.entries(current).filter(([name]) => name !== key)),
    );
    void work((step) => setBusy({ key, step }))
      .catch((error: unknown) => setErrors((current) => ({ ...current, [key]: messageOf(error) })))
      .finally(() => {
        setBusy(null);
        void folderData.reload();
      });
  };

  const serverRow = (server: ProjectView) => {
    const local = serverProjectFor(server, projects, setup?.root ?? null);
    const held = local === null ? 0 : repoFolders(local, folderRepos).size;
    const total = server.repos.length;
    const done = local !== null && held >= total;
    const key = `server:${server.slug}`;
    return (
      <Row
        key={key}
        title={server.displayName}
        detail={
          local === null
            ? `Not on this machine yet. Setting it up puts its ${repositories(total)} in one folder.`
            : `${local.workspaceRoot}, ${held} of ${repositories(total)}`
        }
        pill={
          done
            ? { tone: "success", glyph: "done", label: "Ready" }
            : local === null
              ? { tone: "neutral", glyph: "not-started", label: "Not set up" }
              : { tone: "info", glyph: "in-progress", label: "Partly set up" }
        }
        action={
          done || setup === null
            ? null
            : {
                label: local === null ? "Set up" : "Get the rest",
                disabled: busy !== null,
                run: () =>
                  act(key, (onStep) =>
                    setup.setUp(
                      server,
                      server.repos.map((repo) => repo.name),
                      onStep,
                    ),
                  ),
              }
        }
        busy={busy?.key === key ? busy.step : null}
        error={errors[key] ?? null}
      />
    );
  };

  const legacyRow = ({ project, server }: { project: EnvironmentProject; server: ProjectView }) => {
    const key = `move:${project.id}`;
    return (
      <Row
        key={key}
        title={project.title}
        detail={`Belongs in ${server.displayName}. Moving keeps the folder and its chats, and archives this project.`}
        pill={null}
        action={
          setup === null
            ? null
            : {
                label: `Move into ${server.displayName}`,
                disabled: busy !== null,
                run: () => act(key, () => setup.moveInto(project, server)),
              }
        }
        busy={busy?.key === key ? "Moving" : null}
        error={errors[key] ?? null}
      />
    );
  };

  const legacy = legacyProjects(projects, servers, folderRepos);
  return (
    <div className="flex flex-col gap-1">
      {heading}
      <p className="text-muted-foreground text-sm">
        {setup === null
          ? "Each server is one folder holding its own clones of its repositories."
          : `Each server is one folder in ${setup.root} holding its own clones of its repositories.`}{" "}
        Your own checkouts stay untouched.
      </p>
      <ul className="mt-2 flex flex-col">{servers.map(serverRow)}</ul>
      {legacy.length === 0 ? null : (
        <>
          <h3 className="mt-4 font-medium text-sm">Added as a single repository</h3>
          <ul className="flex flex-col">{legacy.map(legacyRow)}</ul>
        </>
      )}
    </div>
  );
}
