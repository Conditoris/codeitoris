import { describe, expect, it } from "vite-plus/test";

import { CodeitorisApiError } from "../codeitorisApi";
import { isNotFound, setupProblem, setupStateOfError } from "./gitHubSetup";

const apiError = (status: number, code: string | null) =>
  new CodeitorisApiError({ status, code, detail: "refused" });

describe("setupProblem", () => {
  it("has nothing to fix when ready", () => {
    expect(setupProblem({ state: "ready" })).toBeNull();
  });

  it("gives every state one fix", () => {
    const fixes = Object.fromEntries(
      ["off", "links-unavailable", "not-linked", "not-authorised", "expired", "link-changed"].map(
        (state) => [state, setupProblem({ state })?.fix?.kind ?? null],
      ),
    );
    expect(fixes).toEqual({
      off: "recheck",
      "links-unavailable": null,
      "not-linked": "link",
      "not-authorised": "authorise",
      expired: "authorise",
      "link-changed": "authorise",
    });
  });

  it("names both accounts when the link changed", () => {
    const problem = setupProblem({
      state: "link-changed",
      linkedLogin: "ana",
      authorisedLogin: "ana-old",
    });
    expect(problem?.description).toContain("@ana-old");
    expect(problem?.description).toContain("(@ana)");
  });

  it("still offers a fix for a state this version doesn't know", () => {
    expect(setupProblem({ state: "suspended" })?.fix?.kind).toBe("recheck");
  });
});

describe("setupStateOfError", () => {
  it("maps the backend's problem codes to setup states", () => {
    expect(setupStateOfError(apiError(409, "github.authorisation-expired"))).toBe("expired");
    expect(setupStateOfError(apiError(409, "github.not-linked"))).toBe("not-linked");
    expect(setupStateOfError(apiError(409, "github.refused"))).toBeNull();
    expect(setupStateOfError(new Error("boom"))).toBeNull();
  });
});

describe("isNotFound", () => {
  it("is true only for a 404 from the backend", () => {
    expect(isNotFound(apiError(404, "github.pull-not-found"))).toBe(true);
    expect(isNotFound(apiError(409, null))).toBe(false);
  });
});
