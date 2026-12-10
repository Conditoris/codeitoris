import { describe, expect, it } from "vite-plus/test";

import { deploySource } from "./deployApi";

describe("where the deploy pages read from", () => {
  it("reads the backend in every build by default", () => {
    expect(deploySource(true, undefined)).toBe("backend");
    expect(deploySource(false, undefined)).toBe("backend");
  });

  it("uses sample data only in a dev build started with the flag", () => {
    expect(deploySource(true, "1")).toBe("sample");
    expect(deploySource(false, "1")).toBe("backend");
    expect(deploySource(true, "true")).toBe("backend");
  });
});
