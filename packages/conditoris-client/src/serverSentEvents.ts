/** One event from a `text/event-stream` body. */
export interface ServerSentEvent {
  readonly event: string;
  readonly data: string;
}

/**
 * Splits a `text/event-stream` body into events as its chunks arrive. Comments such as keep-alives,
 * and fields other than `event` and `data`, are skipped. Chunks may end anywhere, even inside a
 * line ending.
 */
export class ServerSentEventParser {
  private buffer = "";
  private event = "";
  private data: Array<string> = [];

  push(chunk: string): ReadonlyArray<ServerSentEvent> {
    this.buffer += chunk;
    const events: Array<ServerSentEvent> = [];
    let lineEnd = this.buffer.search(/\r\n|\r|\n/);
    while (lineEnd !== -1) {
      // A lone \r at the end may be the first half of \r\n, so wait for the next chunk.
      if (this.buffer[lineEnd] === "\r" && lineEnd === this.buffer.length - 1) break;
      const line = this.buffer.slice(0, lineEnd);
      const width = this.buffer.startsWith("\r\n", lineEnd) ? 2 : 1;
      this.buffer = this.buffer.slice(lineEnd + width);
      const finished = this.readLine(line);
      if (finished !== null) events.push(finished);
      lineEnd = this.buffer.search(/\r\n|\r|\n/);
    }
    return events;
  }

  private readLine(line: string): ServerSentEvent | null {
    if (line === "") {
      const finished =
        this.data.length === 0
          ? null
          : { event: this.event || "message", data: this.data.join("\n") };
      this.event = "";
      this.data = [];
      return finished;
    }
    if (line.startsWith(":")) return null;
    const colon = line.indexOf(":");
    const field = colon === -1 ? line : line.slice(0, colon);
    const value = colon === -1 ? "" : line.slice(colon + 1).replace(/^ /, "");
    if (field === "event") this.event = value;
    else if (field === "data") this.data.push(value);
    return null;
  }
}
