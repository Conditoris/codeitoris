/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { ProjectView } from "@conditoris/client/memory";
import { ChevronDownIcon } from "lucide-react";
import { type ReactNode, useEffect } from "react";

import { DraftHeroProjectHeading } from "~/components/chat/DraftHeroProjectHeading";
import { InlineButton } from "~/components/ui/button";
import { Menu, MenuPopup, MenuRadioGroup, MenuRadioItem, MenuTrigger } from "~/components/ui/menu";
import type { DraftId } from "~/composerDraftStore";
import { useStableCallback } from "~/hooks/useStableCallback";

import { useCodeitorisStatusStore } from "../codeitorisStatusStore";
import { useServerProjectSetup } from "../serverProjects/useServerProjectSetup";
import { useServers } from "../serverProjects/useServers";
import { registerRouting } from "./draftRouting";
import { useRoutingStore } from "./routingStore";

const ANY = "any";

function ServerPicker({
  draftId,
  servers,
  picked,
}: {
  readonly draftId: DraftId;
  readonly servers: ReadonlyArray<ProjectView>;
  readonly picked: ProjectView | null;
}) {
  const pick = useRoutingStore((state) => state.pick);
  return (
    <Menu>
      <MenuTrigger
        render={<InlineButton tone={picked === null ? "muted" : "picker"} />}
        className="pointer-events-auto"
        aria-label="Choose the server"
      >
        {picked === null ? "Pick a server" : picked.displayName}
        <ChevronDownIcon aria-hidden className="size-3.5 opacity-60" />
      </MenuTrigger>
      <MenuPopup align="center">
        <MenuRadioGroup
          value={picked?.slug ?? ANY}
          onValueChange={(slug: string) => {
            const server = servers.find((candidate) => candidate.slug === slug) ?? null;
            pick(
              draftId,
              server === null ? null : { slug: server.slug, displayName: server.displayName },
            );
          }}
        >
          <MenuRadioItem value={ANY} closeOnClick>
            Any server
          </MenuRadioItem>
          {servers.map((server) => (
            <MenuRadioItem key={server.slug} value={server.slug} closeOnClick>
              {server.displayName}
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
      </MenuPopup>
    </Menu>
  );
}

/**
 * The new-chat heading while signed in: it talks about servers, and a prompt needs none picked
 * because sending it finds the server and task. Signed out, or when the backend could not route a
 * prompt, upstream's heading and project picker show instead.
 */
export function ServerHeroHeading({
  draftId,
  upstream,
}: {
  readonly draftId: DraftId | null;
  readonly upstream: ReactNode;
}) {
  const signedIn = useCodeitorisStatusStore((state) => state.status?.account.state === "signed-in");
  const servers = useServers(signedIn);
  const setup = useServerProjectSetup();
  const asking = useRoutingStore((state) =>
    draftId === null ? false : state.phases[draftId]?.kind === "ask",
  );
  const pickedProject = useRoutingStore((state) =>
    draftId === null ? null : (state.picked[draftId] ?? null),
  );
  const readContext = useStableCallback(() => ({
    servers,
    newProjectsRoot: setup?.newProjectsRoot ?? null,
    setUp: setup?.setUp ?? null,
  }));

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- lets the composer's send route this draft while its start screen shows.
  useEffect(() => {
    if (draftId === null || !signedIn) return;
    return registerRouting(draftId, readContext);
  }, [draftId, signedIn, readContext]);

  if (draftId === null || !signedIn || asking) return upstream;
  const picked =
    pickedProject === null
      ? null
      : (servers.find((server) => server.slug === pickedProject.slug) ?? {
          ...pickedProject,
          repos: [],
        });
  const picker = <ServerPicker draftId={draftId} servers={servers} picked={picked} />;

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col items-center">
      {picked === null ? (
        <h1 className="w-full text-center font-normal text-2xl text-foreground tracking-tight sm:text-3xl">
          What should we build?
        </h1>
      ) : (
        <DraftHeroProjectHeading projectName={picked.displayName}>{picker}</DraftHeroProjectHeading>
      )}
      <p className="mt-2 flex h-6 w-full items-center justify-center gap-1.5 text-muted-foreground text-sm">
        {picked === null ? (
          <>
            <span>Codeitoris finds the server and task.</span>
            {servers.length > 0 ? picker : null}
          </>
        ) : (
          <span>Looks for matching tasks in {picked.displayName} only.</span>
        )}
      </p>
    </div>
  );
}
