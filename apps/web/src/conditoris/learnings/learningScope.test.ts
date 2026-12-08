import { describe, expect, it } from "vite-plus/test";

import { CodeitorisApiError } from "../codeitorisApi";
import { memberAccess } from "../memberAccess";
import { recordProblem, scopeChoices, scopeRequest, splitList } from "./learningScope";

const networks = [
  { slug: "north", displayName: "North", capability: "develop" as const },
  { slug: "south", displayName: "South", capability: "view" as const },
];
const projects = [
  { slug: "north", displayName: "North", repos: [{ name: "Acme/shared-lib" }] },
  { slug: "south", displayName: "South", repos: [{ name: "Acme/south-site" }] },
];
const draft = { level: "global" as const, network: "", repo: "", paths: "" };

describe("scopeChoices", () => {
  it("offers only the places the member holds develop", () => {
    const choices = scopeChoices(memberAccess(networks, projects), networks, projects, true);
    expect(choices.levels).toEqual(["personal", "global", "network", "repo", "module"]);
    expect(choices.networks.map((network) => network.slug)).toEqual(["north"]);
    expect(choices.repos).toEqual(["Acme/shared-lib"]);
  });

  it("offers nothing to a view-only member", () => {
    const viewOnly = networks.map((network) => ({ ...network, capability: "view" as const }));
    const choices = scopeChoices(memberAccess(viewOnly, projects), viewOnly, projects, true);
    expect(choices.levels).toEqual([]);
  });

  it("leaves personal out when moving to the team", () => {
    const choices = scopeChoices(memberAccess(networks, projects), networks, projects, false);
    expect(choices.levels[0]).toBe("global");
  });
});

describe("scopeRequest", () => {
  it("sends only the fields the level needs", () => {
    expect(scopeRequest({ ...draft, network: "north" })).toEqual({
      ok: true,
      scope: { level: "global", paths: [] },
    });
    expect(
      scopeRequest({
        ...draft,
        level: "module",
        repo: "Acme/shared-lib",
        paths: "src/**, docs/*.md",
      }),
    ).toEqual({
      ok: true,
      scope: { level: "module", repo: "Acme/shared-lib", paths: ["src/**", "docs/*.md"] },
    });
  });

  it("says what is missing", () => {
    expect(scopeRequest({ ...draft, level: "network" }).ok).toBe(false);
    expect(scopeRequest({ ...draft, level: "module", repo: "Acme/shared-lib" }).ok).toBe(false);
  });
});

describe("splitList", () => {
  it("splits on commas and lines and drops blanks", () => {
    expect(splitList("deploy, staging\n\n smoke test ,")).toEqual([
      "deploy",
      "staging",
      "smoke test",
    ]);
  });
});

describe("recordProblem", () => {
  it("tells a secret and the hourly cap apart from other refusals", () => {
    const error = (status: number, code: string | null) =>
      new CodeitorisApiError({ status, code, detail: "d" });
    expect(recordProblem(error(400, "learning.secret")).kind).toBe("secret");
    expect(recordProblem(error(429, null)).kind).toBe("cap");
    expect(recordProblem(error(400, "learning.too-long")).kind).toBe("other");
    expect(recordProblem(new Error("offline"))).toEqual({ kind: "other", message: "offline" });
  });
});
