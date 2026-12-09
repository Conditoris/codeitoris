import type { RefView, StartPlanView } from "@conditoris/client/summaries";
import { describe, expect, it } from "vite-plus/test";

import {
  expiryFromDateInput,
  expiryLine,
  pickStartRepos,
  pinTargetProblem,
  refStatePill,
  shownRefs,
  startPrompt,
  summaryIdFromLink,
} from "./summaryModel";

const ref = (overrides: Partial<RefView>): RefView => ({
  id: "r1",
  kind: "pr",
  target: "acme/core#12",
  state: "open",
  ...overrides,
});

describe("refStatePill", () => {
  it("names pull request and session states", () => {
    expect(refStatePill(ref({ state: "open, approved" }))?.label).toBe("Approved");
    expect(refStatePill(ref({ state: "merged" }))?.tone).toBe("success");
    expect(refStatePill(ref({ kind: "session", state: "waiting_on_user" }))?.label).toBe(
      "Waiting on its owner",
    );
  });

  it("says a deleted item no longer exists, whatever its kind", () => {
    expect(refStatePill(ref({ gone: true, state: "no longer exists" }))?.label).toBe(
      "No longer exists",
    );
  });

  it("keeps a ticket's own state name and leaves free-text states to plain text", () => {
    expect(refStatePill(ref({ kind: "ticket", state: "In Review" }))).toMatchObject({
      label: "In Review",
      tone: "warning",
    });
    expect(refStatePill(ref({ kind: "branch", state: "pull request #12 open" }))).toBeNull();
  });
});

describe("shownRefs", () => {
  const items = Array.from({ length: 60 }, (_, index) => ref({ id: `r${index}` }));

  it("shows the first eight of a long group", () => {
    expect(shownRefs(items, false)).toMatchObject({ more: 52 });
    expect(shownRefs(items, false).shown).toHaveLength(8);
    expect(shownRefs(items, true)).toMatchObject({ shown: items, more: 0 });
  });

  it("shows a group that is only a little longer in full", () => {
    expect(shownRefs(items.slice(0, 10), false).more).toBe(0);
  });
});

describe("expiry", () => {
  const now = Date.parse("2026-12-09T12:00:00Z");

  it("says how long is left, and nothing without an expiry", () => {
    expect(expiryLine(null, now)).toBeNull();
    expect(expiryLine("2026-12-09T20:00:00Z", now)).toBe("Expires within a day");
    expect(expiryLine("2026-12-19T12:00:00Z", now)).toMatch(/^Expires in 10 days/);
    expect(expiryLine("2026-12-01T00:00:00Z", now)).toBe("Expired, and about to be removed");
  });

  it("reads a date input as the end of that local day", () => {
    const iso = expiryFromDateInput("2026-12-24");
    expect(iso).not.toBeNull();
    expect(new Date(iso!).getHours()).toBe(23);
    expect(expiryFromDateInput("")).toBeNull();
  });
});

describe("summaryIdFromLink", () => {
  it("reads the id after /s/", () => {
    expect(summaryIdFromLink("https://backend.example.com/s/7Kq2xV")).toBe("7Kq2xV");
    expect(summaryIdFromLink("https://backend.example.com/l/7Kq2xV")).toBeNull();
    expect(summaryIdFromLink("not a link")).toBeNull();
  });
});

describe("pinTargetProblem", () => {
  it("asks for owner/repo#number or a ticket key", () => {
    expect(pinTargetProblem("pr", "acme/core#12")).toBeNull();
    expect(pinTargetProblem("pr", "#12")).toMatch(/owner\/repo#12/);
    expect(pinTargetProblem("ticket", "ABC-12")).toBeNull();
    expect(pinTargetProblem("ticket", "")).toBe("Name the ticket.");
  });
});

describe("startPrompt", () => {
  const plan: StartPlanView = {
    summary: "7Kq2xV",
    project: "north",
    repos: [{ name: "acme/core", branch: "fix-borders" }, { name: "acme/claims" }],
    joinTask: { taskId: "t-1", title: "Borders", project: "north" },
  };
  const link = "https://backend.example.com/s/7Kq2xV";

  it("opens the session from the summary with ids only, never branch names", () => {
    const prompt = startPrompt(plan, link, false);
    expect(prompt).toContain("`fromSummary` set to `7Kq2xV`");
    expect(prompt).not.toContain("fix-borders");
    expect(prompt).not.toContain("taskId");
  });

  it("joins the task only when asked to, and never quotes its title", () => {
    const prompt = startPrompt(plan, link, true);
    expect(prompt).toContain("`taskId` set to `t-1`");
    expect(prompt).not.toContain("Borders");
  });
});

describe("pickStartRepos", () => {
  const onMachine = new Set(["acme/claims"]);
  const canOpen = (repos: ReadonlyArray<string>) => repos.every((repo) => onMachine.has(repo));

  it("opens every repository when one project holds them all", () => {
    expect(pickStartRepos(["acme/claims"], canOpen)).toEqual({
      kind: "all",
      repos: ["acme/claims"],
    });
  });

  it("names the repositories it leaves out", () => {
    expect(pickStartRepos(["acme/core", "acme/claims"], canOpen)).toEqual({
      kind: "some",
      repos: ["acme/claims"],
      leftOut: ["acme/core"],
    });
  });

  it("refuses, naming them, when none can open", () => {
    const picked = pickStartRepos(["acme/core"], canOpen);
    expect(picked.kind).toBe("none");
    expect(picked.kind === "none" && picked.message).toContain("acme/core");
    expect(pickStartRepos([], canOpen).kind).toBe("none");
  });
});
