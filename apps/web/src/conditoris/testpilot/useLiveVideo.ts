import { useEffect, useState } from "react";

import { MjpegParser } from "./mjpeg";
import { readLocalStream, testPilotApi } from "./testPilotApi";

export type VideoMode = "connecting" | "stream" | "frames" | "none";

export interface LiveVideo {
  readonly url: string | null;
  readonly mode: VideoMode;
}

// A stream that sends nothing for this long has dropped. The mod resends its last frame every 2 s.
const STREAM_IDLE_MS = 3_000;
const FRAME_INTERVAL_MS = 1_000;
// While on single frames, the stream is tried again this often.
const STREAM_RETRY_MS = 5_000;

const wait = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const onAbort = () => {
      window.clearTimeout(timer);
      resolve();
    };
    const timer = window.setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal.addEventListener("abort", onAbort, { once: true });
  });

/**
 * The newest frame of a client as an object URL. A client here plays its motion JPEG and falls
 * back to a frame a second while the stream is down. A teammate's client shows the frame the
 * backend relays, once a second.
 */
export function useLiveVideo(
  source: { readonly instance: string } | { readonly account: string } | null,
): LiveVideo {
  const [video, setVideo] = useState<LiveVideo & { readonly key: string | null }>({
    key: null,
    url: null,
    mode: "none",
  });
  const key =
    source === null ? null : "instance" in source ? `i:${source.instance}` : `a:${source.account}`;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- plays a video stream from the environment server, which no store holds.
  useEffect(() => {
    if (key === null) return;
    const abort = new AbortController();
    const { signal } = abort;
    let current: string | null = null;
    const show = (frame: Blob, mode: VideoMode) => {
      if (signal.aborted) return;
      const url = URL.createObjectURL(frame);
      if (current !== null) URL.revokeObjectURL(current);
      current = url;
      setVideo({ key, url, mode });
    };
    const setMode = (mode: VideoMode) =>
      setVideo((previous) =>
        previous.key === key && previous.mode === mode
          ? previous
          : { key, url: previous.key === key ? previous.url : null, mode },
      );
    const id = key.slice(2);

    const pollFrames = async (until: number, fetchFrame: () => Promise<Blob | null>) => {
      setMode("frames");
      while (!signal.aborted && Date.now() < until) {
        const frame = await fetchFrame();
        if (frame !== null) show(frame, "frames");
        await wait(FRAME_INTERVAL_MS, signal);
      }
    };

    const playLocal = async () => {
      while (!signal.aborted) {
        const parser = new MjpegParser();
        await readLocalStream(id, {
          signal,
          idleMs: STREAM_IDLE_MS,
          onChunk: (chunk) => {
            const frames = parser.push(chunk);
            const newest = frames.at(-1);
            if (newest !== undefined) show(new Blob([newest], { type: "image/jpeg" }), "stream");
          },
        });
        if (signal.aborted) return;
        await pollFrames(Date.now() + STREAM_RETRY_MS, () => testPilotApi.localFrame(id, signal));
      }
    };

    const playRemote = () =>
      pollFrames(Number.POSITIVE_INFINITY, () => testPilotApi.remoteFrame(id, signal));

    void (key.startsWith("i:") ? playLocal() : playRemote());
    return () => {
      abort.abort();
      if (current !== null) URL.revokeObjectURL(current);
    };
  }, [key]);

  // A frame from the client shown before belongs to that client, not this one.
  return video.key === key && key !== null
    ? video
    : { url: null, mode: key === null ? "none" : "connecting" };
}
