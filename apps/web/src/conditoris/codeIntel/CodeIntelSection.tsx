/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import {
  type CodeIntelSettings,
  type CodeIntelStatus,
  type LanguageServerView,
  MAX_LANGUAGE_SERVERS,
} from "@conditoris/client/codeIntel";
import { useEffect, useEffectEvent } from "react";

import { SettingsRow, SettingsSection } from "~/components/settings/settingsLayout";
import { Button } from "~/components/ui/button";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { Spinner } from "~/components/ui/spinner";
import { toastManager } from "~/components/ui/toast";

import { messageOf, useBackendData } from "../useBackendData";
import { loadCodeIntelStatus, saveCodeIntelSettings, stopLanguageServer } from "./codeIntelApi";

const SERVER_COUNTS = Array.from({ length: MAX_LANGUAGE_SERVERS + 1 }, (_, count) => count);
const IDLE_MINUTES = [5, 10, 15, 30, 60];
const REFRESH_MS = 10_000;

const countLabel = (count: number) =>
  count === 0 ? "None, find by name only" : count === 1 ? "1 server" : `${count} servers`;

const STATE_LABEL: Record<LanguageServerView["state"], string> = {
  starting: "Starting",
  importing: "Loading the project",
  ready: "Ready",
  failed: "Failed",
};

const folderName = (root: string) => root.split(/[\\/]/).filter(Boolean).at(-1) ?? root;

const loadStatus = () => loadCodeIntelStatus();

function ServerRow({
  server,
  onStop,
}: {
  readonly server: LanguageServerView;
  readonly onStop: () => void;
}) {
  const facts = [
    STATE_LABEL[server.state],
    server.memoryMiB === null ? null : `${server.memoryMiB} MiB`,
  ].filter((fact) => fact !== null);
  return (
    <SettingsRow
      title={folderName(server.root)}
      description={
        <>
          {facts.join(", ")}
          {server.detail === null ? null : `. ${server.detail}`}
        </>
      }
      control={
        <Button size="xs" variant="outline" onClick={onStop}>
          {server.state === "failed" ? "Try again" : "Stop"}
        </Button>
      }
    />
  );
}

/**
 * The person's limit on language servers, and the ones running now. A server holds a project's
 * whole model in memory, so the limit is what keeps a laptop usable beside a game client.
 */
export function CodeIntelSection() {
  const { state, reload } = useBackendData(null, loadStatus);
  const refresh = useEffectEvent(() => {
    if (document.visibilityState === "visible") void reload();
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- servers start, load and stop on the server's own schedule, so the list reads their state again while it is visible.
  useEffect(() => {
    const interval = window.setInterval(refresh, REFRESH_MS);
    return () => window.clearInterval(interval);
  }, []);

  const save = (status: CodeIntelStatus, change: Partial<CodeIntelSettings>) => {
    saveCodeIntelSettings({ ...status.settings, ...change }).then(
      () => void reload(),
      (error: unknown) =>
        toastManager.add({
          type: "error",
          title: "Limit not saved",
          description: messageOf(error),
        }),
    );
  };

  const stop = (root: string) => {
    stopLanguageServer(root).then(
      () => void reload(),
      (error: unknown) =>
        toastManager.add({
          type: "error",
          title: "Server not stopped",
          description: messageOf(error),
        }),
    );
  };

  if (state.kind === "loading") {
    return (
      <SettingsSection title="Code intelligence">
        <div
          role="status"
          aria-label="Loading code intelligence"
          className="flex justify-center p-4"
        >
          <Spinner />
        </div>
      </SettingsSection>
    );
  }
  if (state.kind === "failed") {
    return (
      <SettingsSection title="Code intelligence">
        <SettingsRow
          title="Can't reach this environment's server"
          description={state.message}
          control={
            <Button size="xs" variant="outline" onClick={() => void reload()}>
              Try again
            </Button>
          }
        />
      </SettingsSection>
    );
  }

  const status = state.data;
  const { settings } = status;
  return (
    <SettingsSection title="Code intelligence">
      <SettingsRow
        title="Language servers at once"
        description="Each holds a project in memory, often over a gigabyte. Opening one more repository stops the one used longest ago. With none, go to definition finds declarations by name, marked approximate."
        control={
          <Select
            value={settings.maxServers}
            onValueChange={(maxServers) => maxServers !== null && save(status, { maxServers })}
          >
            <SelectTrigger aria-label="Language servers at once" size="sm">
              <SelectValue>{countLabel(settings.maxServers)}</SelectValue>
            </SelectTrigger>
            <SelectPopup>
              {SERVER_COUNTS.map((count) => (
                <SelectItem key={count} value={count}>
                  {countLabel(count)}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        }
      />
      <SettingsRow
        title="Stop an unused server after"
        description="A stopped server starts again the next time you ask, and loads the project before it answers."
        control={
          <Select
            value={settings.idleMinutes}
            onValueChange={(idleMinutes) => idleMinutes !== null && save(status, { idleMinutes })}
          >
            <SelectTrigger aria-label="Stop an unused server after" size="sm">
              <SelectValue>{`${settings.idleMinutes} minutes`}</SelectValue>
            </SelectTrigger>
            <SelectPopup>
              {[...new Set([...IDLE_MINUTES, settings.idleMinutes])]
                .toSorted((a, b) => a - b)
                .map((minutes) => (
                  <SelectItem key={minutes} value={minutes}>
                    {`${minutes} minutes`}
                  </SelectItem>
                ))}
            </SelectPopup>
          </Select>
        }
      />
      {status.missing === null ? null : (
        <SettingsRow title="Kotlin language server not installed" description={status.missing} />
      )}
      {status.servers.length === 0 ? (
        <SettingsRow
          title="No language server running"
          description="One starts when you go to a definition in a Kotlin or Java file."
        />
      ) : (
        status.servers.map((server) => (
          <ServerRow key={server.root} server={server} onStop={() => stop(server.root)} />
        ))
      )}
      {state.staleBecause === null ? null : (
        <SettingsRow title="This list may be out of date" description={state.staleBecause} />
      )}
    </SettingsSection>
  );
}
