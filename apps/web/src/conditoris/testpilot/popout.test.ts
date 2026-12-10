import { describe, expect, it } from "vite-plus/test";

import { fitToScreen, readBounds } from "./popout";

describe("fitToScreen", () => {
  const screen = { availLeft: 0, availTop: 0, availWidth: 1920, availHeight: 1040 };

  it("keeps a window that fits where it was", () => {
    const bounds = { width: 640, height: 420, left: 200, top: 100 };
    expect(fitToScreen(bounds, screen)).toEqual(bounds);
  });

  it("brings a window from an unplugged monitor back on screen", () => {
    expect(fitToScreen({ width: 640, height: 420, left: -1500, top: 3000 }, screen)).toEqual({
      width: 640,
      height: 420,
      left: 0,
      top: 620,
    });
  });

  it("shrinks a window larger than the screen", () => {
    expect(fitToScreen({ width: 5000, height: 4000, left: 10, top: 10 }, screen)).toEqual({
      width: 1920,
      height: 1040,
      left: 0,
      top: 0,
    });
  });
});

describe("readBounds", () => {
  it("keeps a stored size and place, at least the smallest usable size", () => {
    expect(readBounds('{"width":900.4,"height":500,"left":-1200,"top":40}')).toEqual({
      width: 900,
      height: 500,
      left: -1200,
      top: 40,
    });
    expect(readBounds('{"width":10,"height":10,"left":0,"top":0}')).toMatchObject({
      width: 320,
      height: 240,
    });
  });

  it("ignores missing or damaged values", () => {
    expect(readBounds(null)).toBeNull();
    expect(readBounds("not json")).toBeNull();
    expect(readBounds('{"width":"wide"}')).toBeNull();
  });
});
