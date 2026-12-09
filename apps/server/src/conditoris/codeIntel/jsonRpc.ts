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

class RpcError extends Error {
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

// Past this, a frame is skipped unread: no answer the page asks for comes near it.
const MAX_FRAME_BYTES = 32 * 1024 * 1024;
const MAX_HEADER_BYTES = 8 * 1024;

const concatBytes = (parts: ReadonlyArray<Uint8Array>, length: number) => {
  const out = new Uint8Array(length);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
};

/**
 * Splits framed messages out of a byte stream. A body is collected as a list of chunks and joined
 * once, so a large frame costs one copy however many chunks it arrives in.
 */
export function createFrameReader(onMessage: (message: unknown) => void) {
  let header: Uint8Array = new Uint8Array(0);
  let body: { length: number; have: number; readonly parts: Uint8Array[] | null } | null = null;
  return (chunk: Uint8Array) => {
    let data = chunk;
    while (data.length > 0) {
      if (body !== null) {
        const take = Math.min(data.length, body.length - body.have);
        body.parts?.push(data.subarray(0, take));
        body.have += take;
        data = data.subarray(take);
        if (body.have < body.length) return;
        const parts = body.parts;
        const length = body.length;
        body = null;
        if (parts === null) continue;
        try {
          onMessage(JSON.parse(decoder.decode(concatBytes(parts, length))));
        } catch {
          // A frame that is not JSON is the server's bug; the next frame still parses.
        }
        continue;
      }
      const joined =
        header.length === 0 ? data : concatBytes([header, data], header.length + data.length);
      const headerEnd = indexOfBytes(joined, HEADER_END);
      if (headerEnd === -1) {
        // Without an end in sight this is not a header; keep only what could start one.
        header = joined.length > MAX_HEADER_BYTES ? joined.slice(-HEADER_END.length) : joined;
        return;
      }
      header = new Uint8Array(0);
      const text = decoder.decode(joined.subarray(0, headerEnd));
      const length = Number(/content-length:\s*(\d+)/i.exec(text)?.[1] ?? Number.NaN);
      data = joined.subarray(headerEnd + HEADER_END.length);
      // A frame with no body holds no message.
      if (Number.isNaN(length) || length === 0) continue;
      body = { length, have: 0, parts: length > MAX_FRAME_BYTES ? null : [] };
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
