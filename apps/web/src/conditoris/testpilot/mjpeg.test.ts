import { describe, expect, it } from "vite-plus/test";

import { MjpegParser } from "./mjpeg";

const jpeg = (...body: number[]) => [0xff, 0xd8, ...body, 0xff, 0xd9];
const part = (bytes: number[]) => [
  ...new TextEncoder().encode("--frame\r\nContent-Type: image/jpeg\r\n\r\n"),
  ...bytes,
  13,
  10,
];

describe("MjpegParser", () => {
  it("cuts whole JPEGs out of multipart chunks that split anywhere", () => {
    const first = jpeg(1, 0xff, 0x00, 2);
    const second = jpeg(3, 4);
    const body = new Uint8Array([...part(first), ...part(second)]);
    const parser = new MjpegParser();
    const frames: Array<number[]> = [];
    for (let i = 0; i < body.length; i += 3) {
      for (const frame of parser.push(body.slice(i, i + 3))) frames.push([...frame]);
    }
    expect(frames).toEqual([first, second]);
  });

  it("waits for a frame's end before giving it out", () => {
    const parser = new MjpegParser();
    expect(parser.push(new Uint8Array([0xff, 0xd8, 1, 2]))).toEqual([]);
    expect(parser.push(new Uint8Array([0xff]))).toEqual([]);
    expect(parser.push(new Uint8Array([0xd9])).map((frame) => [...frame])).toEqual([jpeg(1, 2)]);
  });
});
