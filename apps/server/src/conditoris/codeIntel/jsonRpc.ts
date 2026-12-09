// @effect-diagnostics globalTimers:off extendsNativeError:off -- the connection lives with a child process outside the Effect runtime and clears every timer on each completion path.
/**
 * JSON-RPC 2.0 with LSP's `Content-Length` framing, over any pair of byte streams. Server
 * requests (`workspace/configuration`, `window/workDoneProgress/create`) get a neutral answer, so
 * a server never waits on the page for them.
 */

export interface RpcStreams {
  readonly write: (bytes: Uint8Array) => void;
  readonly onData: (listener: (chunk: Uint8Array) => void) => void;
}

interface RpcMessage {
  readonly id?: number | string;
  readonly method?: string;
  readonly params?: unknown;
  readonly result?: unknown;
  readonly error?: { readonly code: number; readonly message: string };
}

export class RpcError extends Error {
  readonly code: number;
  constructor(code: number, message: string) {
    super(message);
    this.code = code;
  }
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const HEADER_END = encoder.encode("\r\n\r\n");

function indexOfBytes(haystack: Uint8Array, needle: Uint8Array): number {
  outer: for (let i = 0; i + needle.length <= haystack.length; i++) {
    for (let j = 0; j < needle.length; j++) if (haystack[i + j] !== needle[j]) continue outer;
    return i;
  }
  return -1;
}

/** Splits framed messages out of a byte stream, keeping any partial frame for the next chunk. */
export function createFrameReader(onMessage: (message: unknown) => void) {
  let buffer: Uint8Array = new Uint8Array(0);
  return (chunk: Uint8Array) => {
    const joined = new Uint8Array(buffer.length + chunk.length);
    joined.set(buffer);
    joined.set(chunk, buffer.length);
    buffer = joined;
    for (;;) {
      const headerEnd = indexOfBytes(buffer, HEADER_END);
      if (headerEnd === -1) return;
      const header = decoder.decode(buffer.subarray(0, headerEnd));
      const length = Number(/content-length:\s*(\d+)/i.exec(header)?.[1] ?? Number.NaN);
      const bodyStart = headerEnd + HEADER_END.length;
      if (Number.isNaN(length)) {
        buffer = buffer.subarray(bodyStart);
        continue;
      }
      if (buffer.length < bodyStart + length) return;
      const body = decoder.decode(buffer.subarray(bodyStart, bodyStart + length));
      buffer = buffer.slice(bodyStart + length);
      try {
        onMessage(JSON.parse(body));
      } catch {
        // A frame that is not JSON is the server's bug; the next frame still parses.
      }
    }
  };
}

export function frame(message: unknown): Uint8Array {
  const body = encoder.encode(JSON.stringify(message));
  const header = encoder.encode(`Content-Length: ${body.length}\r\n\r\n`);
  const out = new Uint8Array(header.length + body.length);
  out.set(header);
  out.set(body, header.length);
  return out;
}

export interface RpcConnection {
  readonly request: (method: string, params: unknown, timeoutMs: number) => Promise<unknown>;
  readonly notify: (method: string, params: unknown) => void;
  /** Fails every request still waiting, as when the process exits. */
  readonly close: (reason: string) => void;
}

export function createRpcConnection(
  streams: RpcStreams,
  onNotification: (method: string, params: unknown) => void,
): RpcConnection {
  let nextId = 1;
  let closed: string | null = null;
  const pending = new Map<
    number,
    { resolve: (value: unknown) => void; reject: (error: Error) => void; timer: NodeJS.Timeout }
  >();
  const send = (message: object) => {
    if (closed === null) streams.write(frame({ jsonrpc: "2.0", ...message }));
  };

  streams.onData(
    createFrameReader((raw) => {
      const message = raw as RpcMessage;
      if (message.method !== undefined && message.id !== undefined) {
        send({ id: message.id, result: answerServerRequest(message.method, message.params) });
        return;
      }
      if (message.method !== undefined) {
        onNotification(message.method, message.params);
        return;
      }
      if (typeof message.id !== "number") return;
      const waiting = pending.get(message.id);
      if (waiting === undefined) return;
      pending.delete(message.id);
      clearTimeout(waiting.timer);
      if (message.error !== undefined) {
        waiting.reject(new RpcError(message.error.code, message.error.message));
      } else {
        waiting.resolve(message.result ?? null);
      }
    }),
  );

  return {
    request: (method, params, timeoutMs) => {
      if (closed !== null) return Promise.reject(new Error(closed));
      const id = nextId++;
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          pending.delete(id);
          send({ method: "$/cancelRequest", params: { id } });
          reject(new Error(`The language server did not answer ${method} in time.`));
        }, timeoutMs);
        pending.set(id, { resolve, reject, timer });
        send({ id, method, params });
      });
    },
    notify: (method, params) => send({ method, params }),
    close: (reason) => {
      if (closed !== null) return;
      closed = reason;
      for (const waiting of pending.values()) {
        clearTimeout(waiting.timer);
        waiting.reject(new Error(reason));
      }
      pending.clear();
    },
  };
}

function answerServerRequest(method: string, params: unknown): unknown {
  if (method === "workspace/configuration") {
    const items = (params as { items?: ReadonlyArray<unknown> } | null)?.items ?? [];
    return items.map(() => null);
  }
  return null;
}
