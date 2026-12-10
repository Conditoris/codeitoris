/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { LiveStateView } from "@conditoris/client/testpilot";
import { useEffect, useState } from "react";

import { Button } from "~/components/ui/button";

import { StatusPill } from "../StatusPill";
import { type LiveTarget, presentTarget, stateSummary, targetName } from "./liveState";
import { testPilotApi } from "./testPilotApi";
import { useLiveVideo, type VideoMode } from "./useLiveVideo";

const REMOTE_STATE_MS = 2_000;

/** A teammate's client's relayed `/state`, read while it is shown. */
function useRemoteState(account: string | null): LiveStateView | null {
  const [state, setState] = useState<{
    readonly account: string;
    readonly view: LiveStateView;
  } | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- polls the backend's relayed state, which has no event stream.
  useEffect(() => {
    if (account === null) return;
    let stopped = false;
    const read = () =>
      testPilotApi.liveState(account).then(
        (next) => {
          if (!stopped) setState({ account, view: next });
        },
        () => undefined,
      );
    void read();
    const timer = window.setInterval(() => void read(), REMOTE_STATE_MS);
    return () => {
      stopped = true;
      window.clearInterval(timer);
    };
  }, [account]);
  return state !== null && state.account === account ? state.view : null;
}

function videoNote(target: LiveTarget, mode: VideoMode, hasFrame: boolean): string | null {
  if (target.kind === "remote") {
    return hasFrame
      ? "A frame a second, relayed through the backend."
      : "No frame in the last 10 seconds.";
  }
  if (mode === "connecting") return "Connecting to the game's video.";
  if (mode === "frames")
    return "The video stream dropped. Showing a frame a second until it is back.";
  return null;
}

/** One client: its state in words, and the game window when there is one. */
export function LiveScreen({ target }: { readonly target: LiveTarget }) {
  const presentation = presentTarget(target);
  const remoteAccount = target.kind === "remote" ? (target.activity.uuid ?? null) : null;
  const source = !presentation.video
    ? null
    : target.kind === "local"
      ? { instance: target.instance.id }
      : remoteAccount === null
        ? null
        : { account: remoteAccount };
  const video = useLiveVideo(source);
  const remoteState = useRemoteState(presentation.video ? remoteAccount : null);
  const note = presentation.video ? videoNote(target, video.mode, video.url !== null) : null;
  const rows = stateSummary(remoteState?.state ?? null);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <div className="flex min-w-0 flex-wrap items-center gap-2" aria-live="polite">
        <StatusPill
          tone={presentation.tone}
          glyph={presentation.glyph}
          label={presentation.label}
        />
        <span className="min-w-0 text-muted-foreground text-xs">{presentation.detail}</span>
      </div>
      {presentation.video ? (
        <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-md bg-muted">
          {video.url === null ? (
            <span className="text-muted-foreground text-xs">{note ?? "Waiting for a frame."}</span>
          ) : (
            <img
              src={video.url}
              alt={`Game window of ${targetName(target)}`}
              className="size-full object-contain"
              draggable={false}
            />
          )}
        </div>
      ) : null}
      {presentation.video && video.url !== null && note !== null ? (
        <span className="text-muted-foreground text-xs">{note}</span>
      ) : null}
      {rows.length === 0 ? null : (
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-xs">
          {rows.map((row) => (
            <div key={row.label} className="contents">
              <dt className="text-muted-foreground">{row.label}</dt>
              <dd className="whitespace-pre-line break-words">{row.value}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}

/** Buttons to pick which client to watch, when there is more than one. */
export function TargetPicker({
  targets,
  selected,
  onSelect,
}: {
  readonly targets: ReadonlyArray<LiveTarget>;
  readonly selected: string;
  readonly onSelect: (key: string) => void;
}) {
  if (targets.length < 2) return null;
  return (
    <div
      role="group"
      aria-label="Game clients"
      className="flex min-w-0 flex-wrap items-center gap-1"
    >
      {targets.map((target) => (
        <Button
          key={target.key}
          size="xs"
          variant={target.key === selected ? "secondary" : "ghost"}
          aria-pressed={target.key === selected}
          onClick={() => onSelect(target.key)}
        >
          {targetName(target)}
        </Button>
      ))}
    </div>
  );
}
