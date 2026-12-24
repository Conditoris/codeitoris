import { describe, expect, it } from "vite-plus/test";

import { pathInFolder } from "./useOpenChatFile";

describe("pathInFolder", () => {
  const folder = "D:\\work\\pets";

  it("takes a path inside the session's folder, however it is written", () => {
    expect(pathInFolder({ folder, path: "src/Pet.kt" })).toBe("src/Pet.kt");
    expect(pathInFolder({ folder, path: "src\\Pet.kt" })).toBe("src/Pet.kt");
    expect(pathInFolder({ folder, path: "d:/work/pets/src/Pet.kt" })).toBe("src/Pet.kt");
  });

  it("refuses what the IDE page can't show", () => {
    for (const path of ["D:\\work\\other\\Pet.kt", "../other/Pet.kt", "~/notes.md", "."]) {
      expect(pathInFolder({ folder, path })).toBeNull();
    }
    expect(pathInFolder({ folder: undefined, path: "src/Pet.kt" })).toBeNull();
  });
});
