import type { RepositoryIdentity } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { CodeitorisApiError } from "../codeitorisApi";
import {
  askProblem,
  catalogueProjectOf,
  followUpProject,
  sourceLabel,
  sourceTarget,
} from "./askModel";

const apiError = (status: number, code: string | null = null) =>
  new CodeitorisApiError({ status, code, detail: `HTTP ${status}` });

const identity = (canonicalKey: string, extra: Partial<RepositoryIdentity> = {}) =>
  ({ canonicalKey, locator: { kind: "remote" }, ...extra }) as unknown as RepositoryIdentity;

describe("askProblem", () => {
  it("offers no button while the ask bar is off, capped or rate limited", () => {
    expect(askProblem(apiError(503, "ask.off"), "north").next).toBe("wait");
    expect(askProblem(apiError(503, "ask.spend-cap"), "north").next).toBe("wait");
    expect(askProblem(apiError(429), "north").next).toBe("wait");
  });

  it("asks for a rephrase when the question holds a secret", () => {
    expect(askProblem(apiError(400, "ask.secret"), "north")).toMatchObject({
      next: "rephrase",
      title: "That question looks like it holds a secret",
    });
  });

  it("retries a failed model call and an unreachable backend", () => {
    expect(askProblem(apiError(503, "ask.model-failed"), "north").next).toBe("retry");
    expect(askProblem(apiError(0), "north")).toMatchObject({
      next: "retry",
      title: "The backend is unreachable",
    });
  });

  it("says the backend is too old when the route itself is missing", () => {
    expect(askProblem(apiError(404), null)).toMatchObject({
      next: "wait",
      title: "This backend has no ask bar yet",
    });
  });

  it("offers every project when the chosen one is hidden or missing", () => {
    expect(askProblem(apiError(403), "north").next).toBe("all-projects");
    expect(askProblem(apiError(404), "north").next).toBe("all-projects");
  });
});

describe("catalogueProjectOf", () => {
  const repos = new Map([
    ["acme/survival", "north"],
    ["acme/shared", "global"],
  ]);

  it("matches the repository by owner and name, ignoring case", () => {
    expect(
      catalogueProjectOf(identity("github.com/x/y", { owner: "Acme", name: "Survival" }), repos),
    ).toBe("north");
  });

  it("falls back to the canonical key and then to a fork's upstream", () => {
    expect(catalogueProjectOf(identity("github.com/acme/shared"), repos)).toBe("global");
    expect(
      catalogueProjectOf(
        identity("github.com/me/survival", {
          origin: { canonicalKey: "github.com/acme/survival" },
        }),
        repos,
      ),
    ).toBe("north");
  });

  it("returns null for a project with no known repository", () => {
    expect(catalogueProjectOf(null, repos)).toBeNull();
    expect(catalogueProjectOf(identity("github.com/acme/other"), repos)).toBeNull();
  });
});

describe("followUpProject", () => {
  const repos = new Map([["acme/survival", "north"]]);
  const north = { key: "e:1", repositoryIdentity: identity("github.com/acme/survival") };
  const northCopy = { key: "e:2", repositoryIdentity: identity("github.com/acme/survival") };
  const other = { key: "e:3", repositoryIdentity: identity("github.com/acme/other") };

  it("prefers the open project when it belongs to the answer's project", () => {
    expect(followUpProject([north, northCopy, other], "e:2", "north", repos)).toBe(northCopy);
  });

  it("takes the first matching project when the open one belongs elsewhere", () => {
    expect(followUpProject([other, north], "e:3", "north", repos)).toBe(north);
  });

  it("uses the open project when the answer names none, and null when nothing matches", () => {
    expect(followUpProject([north, other], "e:3", null, repos)).toBe(other);
    expect(followUpProject([other], null, "north", repos)).toBeNull();
  });
});

describe("sources", () => {
  it("opens learnings and skills in the app, and only web links outside it", () => {
    expect(sourceTarget({ kind: "learning", id: "l1", label: "x", link: "/l/l1" })).toEqual({
      kind: "learning",
      id: "l1",
    });
    expect(sourceTarget({ kind: "skill", id: "s1", label: "folia-port" })).toEqual({
      kind: "skill",
      id: "s1",
    });
    expect(
      sourceTarget({ kind: "runbook", id: "r1", label: "r", link: "https://example.com/r1" }),
    ).toEqual({ kind: "web", url: "https://example.com/r1" });
    expect(sourceTarget({ kind: "catalogue", id: "repo:a/b", label: "a/b" })).toEqual({
      kind: "none",
    });
    expect(
      sourceTarget({ kind: "state", id: "state", label: "s", link: "javascript:alert(1)" }),
    ).toEqual({ kind: "none" });
  });

  it("adds the build time to a state source", () => {
    const label = sourceLabel(
      { kind: "state", id: "state", label: "North state", builtAt: "2026-12-09T10:42:00Z" },
      "UTC",
    );
    expect(label).toMatch(/^North state, built 10:42/);
  });
});
