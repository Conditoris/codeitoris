import { describe, expect, it } from "vite-plus/test";

import { isSafeSkillName, skillFileState, worktreePaths } from "./skillDisk.ts";

describe("skillFileState", () => {
  it("calls a file current only when its bytes match", () => {
    expect(skillFileState("a\n", "a\n")).toBe("current");
    expect(skillFileState("a\n", "a\r\n")).toBe("differs");
    expect(skillFileState("a\n", "missing")).toBe("missing");
    expect(skillFileState("a\n", { unreadable: "EACCES" })).toBe("unknown");
  });
});

describe("worktreePaths", () => {
  it("reads each worktree line of the porcelain output", () => {
    const porcelain = [
      "worktree D:/Dev/repo",
      "HEAD 1257e6486b",
      "branch refs/heads/dev",
      "",
      "worktree D:/Dev/wt/feature",
      "HEAD 048b81307e",
      "detached",
      "",
    ].join("\r\n");
    expect(worktreePaths(porcelain)).toEqual(["D:/Dev/repo", "D:/Dev/wt/feature"]);
  });
});

describe("isSafeSkillName", () => {
  it("refuses a name that would leave the skills folder", () => {
    expect(isSafeSkillName("deploy-checklist")).toBe(true);
    expect(isSafeSkillName("folia_port.v2")).toBe(true);
    expect(isSafeSkillName("..")).toBe(false);
    expect(isSafeSkillName("../escape")).toBe(false);
    expect(isSafeSkillName("a/b")).toBe(false);
    expect(isSafeSkillName("")).toBe(false);
  });
});
