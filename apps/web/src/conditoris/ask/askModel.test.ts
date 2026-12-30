import type { RepositoryIdentity } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { CodeitorisApiError } from "../codeitorisApi";
import {
  askProblem,
  catalogueProjectOf,
  followUpProject,
  notesUnavailable,
  sourceLabel,
  sourceTarget,
} from "./askModel";

const apiError = (status: number, code: string | null = null) =>
  new CodeitorisApiError({ status, code, detail: `HTTP ${status}` });

const identity = (canonicalKey: string, extra: Partial<RepositoryIdentity> = {}) =>
  ({ canonicalKey, locator: { kind: "remote" }, ...extra }) as unknown as RepositoryIdentity;

describe("askProblem", () => {
  it("asks for a rephrase when the question holds a secret", () => {
    expect(askProblem(apiError(400, "ask.secret"))).toMatchObject({
      next: "rephrase",
      title: "That question looks like it holds a secret",
    });
  });

  it("retries an unreachable backend", () => {
    expect(askProblem(apiError(0))).toMatchObject({
      next: "retry",
      title: "The backend is unreachable",
    });
  });

  it("offers every project when the chosen one is hidden or missing", () => {
    expect(askProblem(apiError(403)).next).toBe("all-projects");
    expect(askProblem(apiError(404)).next).toBe("all-projects");
  });
});

describe("notesUnavailable", () => {
  it("lets the code answer what the backend turned down for its own reasons", () => {
    for (const code of ["ask.off", "ask.spend-cap", "ask.model-failed"]) {
      expect(notesUnavailable(apiError(503, code), "north")).toBe(true);
    }
    expect(notesUnavailable(apiError(400, "ask.too-long"), "north")).toBe(true);
    expect(notesUnavailable(apiError(429), "north")).toBe(true);
    expect(notesUnavailable(apiError(404), null)).toBe(true);
  });

  it("never sends a secret, a hidden project or an unreachable backend on to an agent", () => {
    expect(notesUnavailable(apiError(400, "ask.secret"), null)).toBe(false);
    expect(notesUnavailable(apiError(403), "north")).toBe(false);
    expect(notesUnavailable(apiError(404), "north")).toBe(false);
    expect(notesUnavailable(apiError(0), null)).toBe(false);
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
