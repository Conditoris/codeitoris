/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { HotfixView } from "@conditoris/client/hotfix";
import { parseScopedThreadKey } from "@t3tools/client-runtime/environment";
import * as Schema from "effect/Schema";
import { useEffect, useRef, useState } from "react";

import { Button } from "~/components/ui/button";
import { type ComposerThreadTarget, useComposerDraftStore } from "~/composerDraftStore";
import { useStableCallback } from "~/hooks/useStableCallback";

import { CodeitorisApiError } from "../codeitorisApi";
import { useVisibleInterval } from "../devservers/useVisibleInterval";
import { StatusPill } from "../StatusPill";
import { useBackendData } from "../useBackendData";
import {
  type ChatProject,
  type HotfixAccess,
  hotfixPlace,
  type HotfixPlace,
  useHotfixAccess,
} from "./hotfixAccess";
import { hotfixApi } from "./hotfixApi";
import { linkHotfix, registerHotfixChat, unlinkHotfix, useHotfixChats } from "./hotfixChats";
import { declineHotfix, draftAsks, useHotfixDraftMemory } from "./hotfixDraftMemory";
import { briefedHotfix, chatLine, hotfixPrompt } from "./hotfixModel";
import { HotfixAskWindow, HotfixWindow } from "./HotfixWindow";

const POLL_MS = 15_000;
const isApiError = Schema.is(CodeitorisApiError);

// A message can carry a brief for a hotfix that never existed, so one the backend doesn't know unlinks too.
const loadChatHotfix = async (id: string): Promise<HotfixView> => {
  const hotfix = await hotfixApi.hotfix(id).catch((cause: unknown) => {
    if (isApiError(cause) && cause.status === 404) unlinkHotfix(id);
    throw cause;
  });
  // Both free the network, so the chat can ask for another hotfix.
  if (hotfix.state === "cancelled" || hotfix.state === "rolled-back") unlinkHotfix(id);
  return hotfix;
};

/** What a hotfix chat shows above its composer: the pill, where the fix is, and the review. */
function HotfixChatLine({ id }: { readonly id: string }) {
  const { state, reload } = useBackendData(id, loadChatHotfix);
  const [open, setOpen] = useState(false);
  useVisibleInterval(() => void reload(), POLL_MS);
  const line = chatLine(state.kind === "loaded" ? state.data : null);

  return (
    <div className="flex min-h-7 items-center gap-2.5 px-1 pb-2">
      <StatusPill {...line.pill} />
      <span className="min-w-0 flex-1 truncate text-muted-foreground text-xs">{line.text}</span>
      {line.action === null ? null : (
        <Button
          size="xs"
          variant={line.ready ? "default" : "outline"}
          onClick={() => setOpen(true)}
        >
          {line.action}
        </Button>
      )}
      <HotfixWindow
        hotfixId={id}
        open={open}
        onClose={() => {
          setOpen(false);
          void reload();
        }}
      />
    </div>
  );
}

interface Question {
  readonly prompt: string;
  readonly access: HotfixAccess;
  readonly place: HotfixPlace;
  readonly answer: (prompt: string) => void;
}

/**
 * Sits above a chat's composer. It says when a draft would send as a hotfix, asks before that send,
 * and shows the hotfix of a chat that works on one.
 */
export function HotfixComposerBar({
  threadKey,
  target,
  project,
  asking,
}: {
  readonly threadKey: string;
  readonly target: ComposerThreadTarget;
  readonly project: ChatProject | null;
  /** False while a send would not start or steer this chat's own work, such as an edit. */
  readonly asking: boolean;
}) {
  const root = useRef<HTMLDivElement>(null);
  const access = useHotfixAccess();
  const place = access === null || project === null ? null : hotfixPlace(access, project);
  const linked = useHotfixChats((state) => state.links[threadKey] ?? null);
  const offers = asking && place !== null && linked === null;
  const hinted = useComposerDraftStore(
    (state) => offers && draftAsks(target, state.getComposerDraft(target)?.prompt ?? ""),
  );
  const pending = useRef<Question | null>(null);
  const [question, setQuestion] = useState<Question | null>(null);

  useHotfixDraftMemory(target, root, offers);

  const ask = useStableCallback((prompt: string) => {
    const briefed = briefedHotfix(prompt);
    if (briefed !== null) {
      linkHotfix(threadKey, briefed);
      return null;
    }
    if (!offers || access === null || !draftAsks(target, prompt)) return null;
    return new Promise<string>((answer) => {
      pending.current = { prompt, access, place, answer };
      setQuestion(pending.current);
    });
  });

  // Clearing the ref first keeps the answer to one, however the window closes.
  const settle = useStableCallback((promptFor: (prompt: string) => string) => {
    const asked = pending.current;
    if (asked === null) return;
    pending.current = null;
    setQuestion(null);
    asked.answer(promptFor(asked.prompt));
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the composer's send runs outside this component and asks through a module registry.
  useEffect(() => {
    const unregister = registerHotfixChat(threadKey, ask);
    return () => {
      unregister();
      // The person already pressed send, so leaving the chat sends the message as they wrote it.
      settle((prompt) => prompt);
    };
  }, [threadKey, ask, settle]);

  return (
    <div ref={root}>
      {linked !== null ? (
        <HotfixChatLine key={linked} id={linked} />
      ) : hinted ? (
        <p className="px-1 pb-2 text-muted-foreground text-xs">Sends as a hotfix</p>
      ) : null}
      <HotfixAskWindow
        question={question}
        thread={parseScopedThreadKey(threadKey)?.threadId ?? null}
        onRunInChat={() =>
          settle((prompt) => {
            declineHotfix(target, prompt);
            return prompt;
          })
        }
        onStarted={(hotfix) =>
          settle((prompt) => {
            const briefed = hotfixPrompt(prompt, hotfix);
            linkHotfix(threadKey, hotfix.id);
            // In the draft too, so a send that fails from here keeps what the agent needs.
            useComposerDraftStore.getState().setPrompt(target, briefed);
            return briefed;
          })
        }
      />
    </div>
  );
}
