// A frame bigger than this means the stream is not the JPEG parts it should be.
const MAX_BUFFER_BYTES = 8 * 1024 * 1024;

function indexOfMarker(bytes: Uint8Array, marker: number, from: number): number {
  for (let i = from; i < bytes.length - 1; i++) {
    if (bytes[i] === 0xff && bytes[i + 1] === marker) return i;
  }
  return -1;
}

/**
 * Cuts a motion JPEG body into whole JPEGs. Each part's image starts with the JPEG start marker and
 * ends with its end marker. Inside the image data a 0xFF byte is always followed by 0x00, so the
 * end marker cannot appear early.
 */
export class MjpegParser {
  private buffer: Uint8Array<ArrayBuffer> = new Uint8Array(0);

  /** The JPEGs completed by `chunk`, oldest first. */
  push(chunk: Uint8Array): ReadonlyArray<Uint8Array<ArrayBuffer>> {
    const joined = new Uint8Array(this.buffer.length + chunk.length);
    joined.set(this.buffer);
    joined.set(chunk, this.buffer.length);
    const frames: Array<Uint8Array<ArrayBuffer>> = [];
    let rest = joined;
    for (;;) {
      const start = indexOfMarker(rest, 0xd8, 0);
      if (start === -1) {
        // Keep a trailing 0xFF: it may be the first half of the next start marker.
        rest = rest.at(-1) === 0xff ? rest.slice(-1) : new Uint8Array(0);
        break;
      }
      const end = indexOfMarker(rest, 0xd9, start + 2);
      if (end === -1) {
        rest = rest.slice(start);
        break;
      }
      frames.push(rest.slice(start, end + 2));
      rest = rest.slice(end + 2);
    }
    this.buffer = rest.length > MAX_BUFFER_BYTES ? new Uint8Array(0) : rest;
    return frames;
  }
}
