// @effect-diagnostics globalTimers:off -- each client's event follower and frame relay are plain loops that the bridge aborts when the client stops or the server shuts down.
import { ServerSentEventParser } from "@conditoris/client/serverSentEvents";
import type { LocalInstance } from "@conditoris/client/testpilot";

/** What `testpilot run` prints once the game answers. The port and token never leave the machine. */
export interface RunOutput {
  readonly id: string;
  readonly port: number;
  readonly token: string;
  readonly pid: number;
  readonly started: boolean;
}

export function parseRunOutput(stdout: string): RunOutput | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stdout);
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null) return null;
  const { id, port, token, pid, started } = parsed as Record<string, unknown>;
  if (typeof id !== "string" || typeof token !== "string" || token === "") return null;
  if (typeof port !== "number" || !Number.isInteger(port) || port < 1 || port > 65_535) return null;
  if (typeof pid !== "number" || !Number.isInteger(pid)) return null;
  return { id, port, token, pid, started: started !== false };
}

interface Instance {
  readonly id: string;
  readonly account: string;
  phase: LocalInstance["phase"];
  endpoint: { readonly port: number; readonly token: string } | null;
  pid: number | null;
  connection: string | null;
  address: string | null;
  error: string | null;
  stopping: boolean;
  watch: AbortController | null;
}

export interface InstanceOptions {
  readonly fetch: typeof fetch;
  /** Called when a client starts, stops or crashes, so the backend learns what runs here. */
  readonly changed: () => void;
  /** Whether the backend knows the account, so its frames can be relayed. */
  readonly relayable: (account: string) => boolean;
  /** Sends a frame and `/state` for remote viewers. Answers whether anyone watches. */
  readonly relay: (
    account: string,
    frame: Uint8Array,
    state: Record<string, unknown> | null,
  ) => Promise<boolean>;
  readonly timing?: Partial<typeof DEFAULT_TIMING>;
}

const DEFAULT_TIMING = {
  /** The mod sends a comment every 15 seconds, so this much silence means the stream is gone. */
  eventsIdleMs: 45_000,
  healthTimeoutMs: 3_000,
  healthChecks: 3,
  retryMs: 2_000,
  watchedRelayMs: 1_000,
  unwatchedRelayMs: 10_000,
};

const RELAY_WIDTH = 640;
// The backend takes a frame of 512 KiB as base64 and a state of 64 KiB.
const MAX_RELAY_FRAME_BYTES = 380 * 1024;
const MAX_RELAY_STATE_CHARS = 60 * 1024;

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    if (signal.aborted) return resolve();
    const timer = setTimeout(resolve, ms);
    signal.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true },
    );
  });

/**
 * A `/state` that fits the backend's cap. The largest top-level fields, such as nearby entities,
 * go first, so position, screen and chat survive.
 */
function relayState(state: unknown): Record<string, unknown> | null {
  if (typeof state !== "object" || state === null || Array.isArray(state)) return null;
  const sized = Object.entries(state as Record<string, unknown>)
    .map(([key, value]) => ({
      key,
      value,
      size: (JSON.stringify(value) ?? "").length + key.length + 4,
    }))
    .toSorted((a, b) => a.size - b.size);
  let total = 2;
  const kept: Record<string, unknown> = {};
  for (const field of sized) {
    if (total + field.size > MAX_RELAY_STATE_CHARS) break;
    total += field.size;
    kept[field.key] = field.value;
  }
  return kept;
}

/**
 * The game clients this machine's bridge started. Each running client has a follower on its
 * `/events`, which tracks the connection and notices when the game is gone, and a relay that
 * sends a frame a second to the backend while someone watches remotely.
 */
export class LocalInstances {
  private readonly instances = new Map<string, Instance>();
  private readonly options: InstanceOptions;
  private readonly timing: typeof DEFAULT_TIMING;

  constructor(options: InstanceOptions) {
    this.options = options;
    this.timing = { ...DEFAULT_TIMING, ...options.timing };
  }

  list(): ReadonlyArray<LocalInstance> {
    return [...this.instances.values()].map(
      ({ id, account, phase, connection, address, error }) => ({
        id,
        account,
        phase,
        connection,
        address,
        error,
      }),
    );
  }

  /** Ids the backend should count as running here, starting ones included. */
  live(): ReadonlyArray<string> {
    return [...this.instances.values()]
      .filter((instance) => instance.phase !== "crashed")
      .map((instance) => instance.id);
  }

  /** Why a launch of `id` as `account` may not start now, or null when it may. */
  launchRefusal(id: string, account: string): string | null {
    for (const instance of this.instances.values()) {
      if (instance.phase === "crashed") continue;
      if (instance.id === id && instance.phase === "starting") {
        return `Instance ${id} is already starting.`;
      }
      if (instance.id !== id && instance.account.toLowerCase() === account.toLowerCase()) {
        return `${account} already plays as instance ${instance.id} on this machine, and one account can be online once. Use that instance or stop it first.`;
      }
    }
    return null;
  }

  starting(id: string, account: string): void {
    this.forget(id);
    this.instances.set(id, {
      id,
      account,
      phase: "starting",
      endpoint: null,
      pid: null,
      connection: null,
      address: null,
      error: null,
      stopping: false,
      watch: null,
    });
    this.options.changed();
  }

  failedToStart(id: string, error: string): void {
    const instance = this.instances.get(id);
    if (instance === undefined) return;
    instance.phase = "crashed";
    instance.error = error;
    this.options.changed();
  }

  running(id: string, output: RunOutput): void {
    const instance = this.instances.get(id);
    if (instance === undefined) return;
    instance.phase = "running";
    instance.endpoint = { port: output.port, token: output.token };
    instance.pid = output.pid;
    instance.error = null;
    instance.watch?.abort();
    const watch = new AbortController();
    instance.watch = watch;
    void this.follow(instance, watch.signal);
    void this.relay(instance, watch.signal);
    this.options.changed();
  }

  knows(id: string): boolean {
    return this.instances.has(id);
  }

  /** The launcher could not stop it, so it stays tracked, with the reason. */
  stopFailed(id: string, error: string): void {
    const instance = this.instances.get(id);
    if (instance === undefined) return;
    instance.stopping = false;
    instance.error = error;
    this.options.changed();
  }

  markStopping(id: string): void {
    const instance = this.instances.get(id);
    if (instance !== undefined) instance.stopping = true;
  }

  forget(id: string): void {
    const instance = this.instances.get(id);
    if (instance === undefined) return;
    instance.watch?.abort();
    this.instances.delete(id);
    this.options.changed();
  }

  close(): void {
    for (const instance of this.instances.values()) instance.watch?.abort();
  }

  /** A call to the running client's own API, with its token. Null when it is not running. */
  request(
    id: string,
    path: string,
    init: { readonly method?: string; readonly body?: string; readonly signal?: AbortSignal } = {},
  ): Promise<Response> | null {
    const endpoint = this.instances.get(id)?.endpoint;
    if (
      endpoint === undefined ||
      endpoint === null ||
      this.instances.get(id)?.phase !== "running"
    ) {
      return null;
    }
    return this.options.fetch(`http://127.0.0.1:${endpoint.port}${path}`, {
      method: init.method ?? "GET",
      headers: {
        authorization: `Bearer ${endpoint.token}`,
        ...(init.body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(init.body === undefined ? {} : { body: init.body }),
      ...(init.signal === undefined ? {} : { signal: init.signal }),
    });
  }

  /** The running client's motion JPEG. `close` ends it when the viewer leaves. */
  async openStream(
    id: string,
    fps: number,
    width: number,
  ): Promise<{ readonly response: Response; readonly close: () => void } | null> {
    const abort = new AbortController();
    const response = await this.request(id, `/stream?fps=${fps}&width=${width}`, {
      signal: abort.signal,
    })?.catch(() => null);
    if (response === undefined || response === null || !response.ok || response.body === null) {
      abort.abort();
      return null;
    }
    return { response, close: () => abort.abort() };
  }

  private async healthy(instance: Instance, signal: AbortSignal): Promise<boolean> {
    const response = await this.request(instance.id, "/health", {
      signal: AbortSignal.any([signal, AbortSignal.timeout(this.timing.healthTimeoutMs)]),
    })?.catch(() => null);
    await response?.body?.cancel().catch(() => undefined);
    return response?.ok === true;
  }

  private async follow(instance: Instance, signal: AbortSignal): Promise<void> {
    while (!signal.aborted) {
      await this.readEvents(instance, signal).catch(() => undefined);
      if (signal.aborted) return;
      instance.connection = null;
      let alive = false;
      for (let check = 0; check < this.timing.healthChecks && !signal.aborted; check++) {
        if (await this.healthy(instance, signal)) {
          alive = true;
          break;
        }
        await sleep(this.timing.retryMs, signal);
      }
      if (signal.aborted) return;
      // A stop in progress may still fail, and then the game is watched again.
      if (!alive && instance.stopping) {
        await sleep(this.timing.retryMs, signal);
        continue;
      }
      if (!alive) {
        instance.phase = "crashed";
        instance.error = "The game closed or stopped answering.";
        instance.endpoint = null;
        this.options.changed();
        return;
      }
      await sleep(this.timing.retryMs, signal);
    }
  }

  private async readEvents(instance: Instance, signal: AbortSignal): Promise<void> {
    const quiet = new AbortController();
    const response = await this.request(instance.id, "/events", {
      signal: AbortSignal.any([signal, quiet.signal]),
    });
    if (response === undefined || response === null || !response.ok || response.body === null) {
      await response?.body?.cancel().catch(() => undefined);
      return;
    }
    const parser = new ServerSentEventParser();
    const decoder = new TextDecoder();
    const reader = response.body.getReader();
    let idle = setTimeout(() => quiet.abort(), this.timing.eventsIdleMs);
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) return;
        clearTimeout(idle);
        idle = setTimeout(() => quiet.abort(), this.timing.eventsIdleMs);
        for (const event of parser.push(decoder.decode(value, { stream: true }))) {
          if (event.event !== "connection") continue;
          const data = parseObject(event.data);
          instance.connection = typeof data?.state === "string" ? data.state : null;
          instance.address = typeof data?.address === "string" ? data.address : null;
        }
      }
    } finally {
      clearTimeout(idle);
      reader.releaseLock();
    }
  }

  private async relay(instance: Instance, signal: AbortSignal): Promise<void> {
    while (!signal.aborted) {
      const watched = await this.relayOnce(instance, signal).catch(() => false);
      await sleep(watched ? this.timing.watchedRelayMs : this.timing.unwatchedRelayMs, signal);
    }
  }

  private async relayOnce(instance: Instance, signal: AbortSignal): Promise<boolean> {
    if (!this.options.relayable(instance.account)) return false;
    const timeout = () => AbortSignal.any([signal, AbortSignal.timeout(5_000)]);
    const frameResponse = await this.request(instance.id, `/frame?width=${RELAY_WIDTH}`, {
      signal: timeout(),
    });
    if (frameResponse === null || !frameResponse.ok) return false;
    const frame = new Uint8Array(await frameResponse.arrayBuffer());
    if (frame.byteLength > MAX_RELAY_FRAME_BYTES) return false;
    const stateResponse = await this.request(instance.id, "/state", { signal: timeout() });
    const state = stateResponse?.ok
      ? relayState(await stateResponse.json().catch(() => null))
      : null;
    return this.options.relay(instance.account, frame, state);
  }
}

function parseObject(text: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(text);
    return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}
