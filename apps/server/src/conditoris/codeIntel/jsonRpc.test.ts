import { describe, expect, it } from "vite-plus/test";

import { createFrameReader, frame } from "./jsonRpc.ts";

const read = (chunks: ReadonlyArray<Uint8Array>) => {
  const messages: unknown[] = [];
  const reader = createFrameReader((message) => messages.push(message));
  for (const chunk of chunks) reader(chunk);
  return messages;
};

const join = (...parts: ReadonlyArray<Uint8Array>) => {
  const out = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
};

describe("createFrameReader", () => {
  it("reads a message that arrives one byte at a time", () => {
    const bytes = frame({ id: 1, result: "Grüße" });
    expect(read([...bytes].map((byte) => new Uint8Array([byte])))).toEqual([
      { id: 1, result: "Grüße" },
    ]);
  });

  it("reads several messages from one chunk", () => {
    expect(read([join(frame({ id: 1 }), frame({ id: 2 }), frame({ id: 3 }))])).toEqual([
      { id: 1 },
      { id: 2 },
      { id: 3 },
    ]);
  });

  it("skips a frame past the size limit and reads the next one", () => {
    const huge = new TextEncoder().encode(`Content-Length: ${64 * 1024 * 1024}\r\n\r\n`);
    const filler = new Uint8Array(64 * 1024 * 1024).fill(32);
    expect(read([huge, filler.subarray(0, 1000), filler.subarray(1000), frame({ id: 9 })])).toEqual(
      [{ id: 9 }],
    );
  });

  it("skips a body that is not JSON", () => {
    const broken = new TextEncoder().encode("Content-Length: 3\r\n\r\n{{{");
    expect(read([broken, frame({ id: 4 })])).toEqual([{ id: 4 }]);
  });
});
