import { describe, expect, it } from "@effect/vitest";

import { ServerSentEventParser } from "./serverSentEvents.ts";

describe("ServerSentEventParser", () => {
  it("reads named events and skips keep-alive comments", () => {
    const parser = new ServerSentEventParser();
    const events = parser.push(
      'event: ready\ndata: {}\n\n: keep-alive\n\nevent: task\ndata: {"id":"t1"}\n\n',
    );
    expect(events).toEqual([
      { event: "ready", data: "{}" },
      { event: "task", data: '{"id":"t1"}' },
    ]);
  });

  it("keeps an event split across chunks, even inside a CRLF", () => {
    const parser = new ServerSentEventParser();
    expect(parser.push("event: wa")).toEqual([]);
    expect(parser.push("ke\r")).toEqual([]);
    expect(parser.push('\ndata: {"a":1}\r\n')).toEqual([]);
    expect(parser.push("\r\n")).toEqual([{ event: "wake", data: '{"a":1}' }]);
  });

  it("joins data lines and names an unnamed event message", () => {
    const parser = new ServerSentEventParser();
    expect(parser.push("data: one\ndata: two\n\n")).toEqual([
      { event: "message", data: "one\ntwo" },
    ]);
  });
});
