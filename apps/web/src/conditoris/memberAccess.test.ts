import { describe, expect, it } from "vite-plus/test";

import {
  holds,
  learningProject,
  memberAccess,
  skillProject,
  skillScopeLabel,
} from "./memberAccess";

const access = memberAccess(
  [
    { slug: "sunnysmp", displayName: "SunnySMP", capability: "develop" },
    { slug: "cutecraft", displayName: "CuteCraft", capability: "view" },
  ],
  [
    { slug: "global", displayName: "Global", repos: [{ name: "Conditoris/CrystalCore" }] },
    { slug: "sunnysmp", displayName: "SunnySMP", repos: [{ name: "SunnySMP/survival-s3" }] },
    { slug: "cutecraft", displayName: "CuteCraft", repos: [{ name: "CuteCraft/survival" }] },
  ],
);

describe("holds", () => {
  it("ranks capabilities, so develop includes view", () => {
    expect(holds(access, "view", "sunnysmp")).toBe(true);
    expect(holds(access, "develop", "sunnysmp")).toBe(true);
    expect(holds(access, "deploy", "sunnysmp")).toBe(false);
    expect(holds(access, "develop", "cutecraft")).toBe(false);
  });

  it("grants the global project what the member holds on any network", () => {
    expect(holds(access, "develop", "global")).toBe(true);
    expect(holds(access, "admin", "global")).toBe(false);
  });

  it("grants nothing on an unknown project", () => {
    expect(holds(access, "view", "elsewhere")).toBe(false);
    expect(holds(access, "view", null)).toBe(false);
  });
});

describe("learningProject", () => {
  it("follows the repo of a repo or module learning to its project, ignoring case", () => {
    expect(
      learningProject(access, { level: "module", label: "m", repo: "cutecraft/SURVIVAL" }),
    ).toBe("cutecraft");
    expect(learningProject(access, { level: "network", label: "n", network: "sunnysmp" })).toBe(
      "sunnysmp",
    );
    expect(learningProject(access, { level: "global", label: "g" })).toBe("global");
    expect(learningProject(access, { level: "personal", label: "p" })).toBeNull();
  });
});

describe("skillProject", () => {
  it("reads each scope form", () => {
    expect(skillProject(access, "global")).toBe("global");
    expect(skillProject(access, "network:cutecraft")).toBe("cutecraft");
    expect(skillProject(access, "repo:Conditoris/CrystalCore")).toBe("global");
    expect(skillProject(access, "repo:someone/unknown")).toBeNull();
  });

  it("labels scopes the way people say them", () => {
    expect(skillScopeLabel("global")).toBe("All networks");
    expect(skillScopeLabel("network:sunnysmp")).toBe("sunnysmp");
    expect(skillScopeLabel("repo:Conditoris/CrystalCore")).toBe("Conditoris/CrystalCore");
  });
});
