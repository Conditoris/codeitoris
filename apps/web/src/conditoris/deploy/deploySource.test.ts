import { describe, expect, it } from "vite-plus/test";

import { deploySource } from "./deployApi";

describe("where the deploy pages read from", () => {
  it("uses sample data only in a dev build", () => {
    expect(deploySource(true, false)).toBe("sample");
    expect(deploySource(false, false)).toBe("off");
  });

  it("uses the backend in every build once its routes exist", () => {
    expect(deploySource(true, true)).toBe("backend");
    expect(deploySource(false, true)).toBe("backend");
  });
});
