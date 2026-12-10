import { describe, expect, it } from "vite-plus/test";

import { readBounds } from "./popout";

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
