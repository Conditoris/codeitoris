import type { AskAnswerView } from "@conditoris/client/ask";
import type { ProjectView } from "@conditoris/client/memory";
import { describe, expect, it } from "vite-plus/test";

import type { Destination } from "../routing/routeModel";
import { codeAnswer, notesAnswered, searchPlace } from "./codeSearchModel";

const servers = [
  { slug: "global", displayName: "Global", repos: [] },
  { slug: "north", displayName: "North", repos: [] },
] as unknown as ReadonlyArray<ProjectView>;

const destination = (slug: string, taskId: string | null = null): Destination => ({
  project: { slug, displayName: slug },
  repos: [`acme/${slug}`],
  taskId,
});

describe("notesAnswered", () => {
  const answer = (patch: Partial<AskAnswerView>) =>
    ({ question: "q", answer: "a", sources: [], followUp: { prompt: "q" }, ...patch }) as never;
  const source = { kind: "state", id: "state", label: "s" };

  it("believes the backend over the sources", () => {
    expect(notesAnswered(answer({ answered: false, sources: [source] }))).toBe(false);
    expect(notesAnswered(answer({ answered: true }))).toBe(true);
  });

  it("goes by the sources when an older backend doesn't say", () => {
    expect(notesAnswered(answer({ sources: [source] }))).toBe(true);
    expect(notesAnswered(answer({}))).toBe(false);
  });
});

describe("searchPlace", () => {
  it("never joins a task that already has an agent at work", () => {
    expect(searchPlace({ kind: "go", to: destination("north", "k1") }, null, servers)).toEqual({
      kind: "go",
      to: destination("north"),
    });
  });

  it("looks in the picked project, with the repositories routing found there", () => {
    expect(searchPlace({ kind: "go", to: destination("north") }, "north", servers)).toMatchObject({
      to: { project: { slug: "north" }, repos: ["acme/north"] },
    });
    expect(searchPlace({ kind: "go", to: destination("global") }, "north", servers)).toMatchObject({
      to: { project: { slug: "north" }, repos: [] },
    });
  });

  it("asks which project when routing can't tell or is down", () => {
    const choose = { kind: "choose", candidates: [destination("north")] } as const;
    expect(searchPlace(choose, null, servers)).toEqual({
      kind: "pick-project",
      projects: [{ slug: "north", displayName: "north" }],
    });
    expect(searchPlace(null, null, servers)).toMatchObject({
      kind: "pick-project",
      projects: [{ slug: "global" }, { slug: "north" }],
    });
  });

  it("refuses without a project the person can see", () => {
    expect(searchPlace({ kind: "refuse", message: "No." }, "north", servers).kind).toBe("refuse");
    expect(searchPlace(null, "south", servers).kind).toBe("refuse");
    expect(searchPlace(null, null, []).kind).toBe("refuse");
  });
});

describe("codeAnswer", () => {
  const projection = (status: string, ...texts: string[]) =>
    ({
      runs: [{ status }],
      turnItems: [
        ...texts.map((text) => ({ type: "assistant_message", text, streaming: false })),
        { type: "checkpoint" },
      ],
    }) as never;
  const quiet = { hasPendingApprovals: false, hasPendingUserInput: false };

  it("shows the last thing the agent said", () => {
    expect(codeAnswer(projection("completed", "Looking.", "It's in Shop.kt.", " "), quiet)).toEqual(
      { state: "done", text: "It's in Shop.kt.", streaming: false },
    );
  });

  it("is working before the chat arrives, and says when it needs the person or stopped", () => {
    expect(codeAnswer(null, null)).toMatchObject({ state: "working", text: null });
    expect(
      codeAnswer(projection("running"), { ...quiet, hasPendingApprovals: true }),
    ).toMatchObject({ state: "needs-you" });
    expect(codeAnswer(projection("failed"), quiet)).toMatchObject({ state: "stopped" });
  });
});
