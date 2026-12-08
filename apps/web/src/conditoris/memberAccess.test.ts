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
    { slug: "north", displayName: "North", capability: "develop" },
    { slug: "south", displayName: "South", capability: "view" },
  ],
  [
    { slug: "global", displayName: "Global", repos: [{ name: "Acme/shared-lib" }] },
    { slug: "north", displayName: "North", repos: [{ name: "North/survival" }] },
    { slug: "south", displayName: "South", repos: [{ name: "South/survival" }] },
  ],
);

describe("holds", () => {
  it("ranks capabilities, so develop includes view", () => {
    expect(holds(access, "view", "north")).toBe(true);
    expect(holds(access, "develop", "north")).toBe(true);
    expect(holds(access, "deploy", "north")).toBe(false);
    expect(holds(access, "develop", "south")).toBe(false);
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
    expect(learningProject(access, { level: "module", label: "m", repo: "south/SURVIVAL" })).toBe(
      "south",
    );
    expect(learningProject(access, { level: "network", label: "n", network: "north" })).toBe(
      "north",
    );
    expect(learningProject(access, { level: "global", label: "g" })).toBe("global");
    expect(learningProject(access, { level: "personal", label: "p" })).toBeNull();
  });
});

describe("skillProject", () => {
  it("reads each scope form", () => {
    expect(skillProject(access, "global")).toBe("global");
    expect(skillProject(access, "network:south")).toBe("south");
    expect(skillProject(access, "repo:Acme/shared-lib")).toBe("global");
    expect(skillProject(access, "repo:someone/unknown")).toBeNull();
  });

  it("labels scopes the way people say them", () => {
    expect(skillScopeLabel("global")).toBe("All networks");
    expect(skillScopeLabel("network:north")).toBe("north");
    expect(skillScopeLabel("repo:Acme/shared-lib")).toBe("Acme/shared-lib");
  });
});
