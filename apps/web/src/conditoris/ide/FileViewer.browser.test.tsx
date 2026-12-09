import type {
  CorrectionDraftView,
  DraftFile,
  PlacedFileView,
  PlaceRequest,
} from "@conditoris/client/corrections";
import type { EnvironmentId } from "@t3tools/contracts";
import { useState } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "../../index.css";
import { render } from "../../../test/render";

const ARENA = ["class Arena {", "  fun open() {", "    spawnAll()", "  }", "}"].join("\n");
const KIT = ["object Kit {", "  val size = 3", "}"].join("\n");
const FILES: Record<string, string> = { "src/Arena.kt": ARENA, "src/Kit.kt": KIT };

const state = vi.hoisted(() => ({
  saved: [] as Array<ReadonlyArray<DraftFile>>,
  stored: [] as ReadonlyArray<DraftFile>,
  submitted: false,
  place: (request: PlaceRequest): ReadonlyArray<PlacedFileView> =>
    request.files.map((file) => ({
      path: file.path,
      available: true,
      corrections: file.corrections.map((correction) => ({
        id: correction.id,
        status: "placed" as const,
        startLine: correction.startLine,
        endLine: correction.endLine,
        original: null,
      })),
    })),
}));

const viewOf = (files: ReadonlyArray<DraftFile>): CorrectionDraftView => ({
  sessionId: "session-1",
  state: files.length === 0 ? "none" : state.submitted ? "submitted" : "open",
  files,
  submissionId: null,
  machine: "laptop",
  updatedAt: null,
  submittedAt: null,
});

vi.mock(import("~/components/files/projectFilesQueryState"), async (original) => ({
  ...(await original()),
  useProjectFileQuery: ((_environmentId: unknown, _folder: unknown, path: string) => ({
    data: { contents: FILES[path] ?? "", truncated: false },
    error: null,
    readError: null,
    isPending: false,
  })) as never,
}));
vi.mock(import("../corrections/correctionsApi"), () => ({
  correctionsApi: {
    draft: async () => viewOf(state.stored),
    save: async (_sessionId: string, files: ReadonlyArray<DraftFile>) => {
      state.saved.push(files);
      state.stored = files;
      return viewOf(files);
    },
    discard: async () => undefined,
    submit: async () => {
      state.submitted = true;
      return viewOf(state.stored);
    },
    withdraw: async () => viewOf(state.stored),
    place: async (request: PlaceRequest) => ({ files: state.place(request) }),
    keepOriginals: async () => undefined,
  },
}));

import { useCorrections } from "../corrections/useCorrections";
import { FileViewer } from "./FileViewer";

function Harness() {
  const [tabs, setTabs] = useState<ReadonlyArray<string>>(["src/Arena.kt", "src/Kit.kt"]);
  const [active, setActive] = useState<string | null>("src/Arena.kt");
  const corrections = useCorrections({
    sessionId: "session-1",
    folder: "D:/work/arena",
    worktree: null,
    changes: new Map(),
  });
  return (
    <div style={{ height: 600, display: "flex" }}>
      <FileViewer
        environmentId={"env-1" as EnvironmentId}
        folder="D:/work/arena"
        tabs={tabs}
        active={active}
        changes={new Map()}
        worktree={null}
        corrections={corrections}
        pull={null}
        reveal={null}
        onSelect={setActive}
        onClose={(path) => {
          setTabs((current) => current.filter((tab) => tab !== path));
          setActive("src/Kit.kt");
        }}
        onOpenAt={setActive}
      />
    </div>
  );
}

const correction = (id: string, startLine: number, endLine: number) => ({
  id,
  kind: "replace" as const,
  startLine,
  endLine,
  note: `Note ${id}`,
  mockup: null,
});

const arenaWith = (corrections: DraftFile["corrections"]): DraftFile => ({
  repo: "",
  path: "src/Arena.kt",
  commit: null,
  contentHash: "hash",
  clean: false,
  corrections,
});

const line = (text: string) => page.getByText(text, { exact: true });

async function correctLine(text: string) {
  await line(text).click();
  await expect.element(page.getByRole("button", { name: /^Correct line/ })).toBeVisible();
  await userEvent.keyboard("{Alt>}{Enter}{/Alt}");
}

async function savedCorrection() {
  await vi.waitFor(() => expect(state.saved.length).toBeGreaterThan(0), { timeout: 3_000 });
  return state.saved.at(-1)![0]!.corrections.at(-1)!;
}

/** A draft holding `stored`, and the default placements again once the test ends. */
function freshDraft(stored: ReadonlyArray<DraftFile> = []) {
  const placeDefault = state.place;
  localStorage.clear();
  state.saved = [];
  state.submitted = false;
  state.stored = stored;
  return {
    [Symbol.dispose]: () => {
      state.place = placeDefault;
    },
  };
}

describe("FileViewer", () => {
  it("opens a file with highlighting and switches tabs", async () => {
    using _draft = freshDraft();
    await using _screen = await render(<Harness />);
    await expect.element(line("    spawnAll()")).toBeVisible();
    await expect
      .element(page.getByRole("tab", { name: "Arena.kt" }))
      .toHaveAttribute("aria-selected", "true");

    await page.getByRole("tab", { name: "Kit.kt" }).click();
    await expect.element(line("  val size = 3")).toBeVisible();

    await page.getByRole("button", { name: "Close Kit.kt" }).click();
    await expect.element(page.getByRole("tab", { name: "Kit.kt" })).not.toBeInTheDocument();
  });

  it("shows a second file beside the first", async () => {
    using _draft = freshDraft();
    await using _screen = await render(<Harness />);
    await page.getByRole("button", { name: "Split" }).click();
    const second = page.getByRole("tablist", { name: "Files in the second pane" });
    await second.getByRole("tab", { name: "Kit.kt" }).click();
    await expect.element(line("    spawnAll()")).toBeVisible();
    await expect.element(line("  val size = 3")).toBeVisible();
  });

  it("replaces a line with a note", async () => {
    using _draft = freshDraft();
    await using _screen = await render(<Harness />);
    await correctLine("    spawnAll()");
    await page.getByRole("textbox", { name: "Note for the agent" }).fill("Spawn one at a time.");
    await page.getByRole("button", { name: "Add correction" }).click();

    expect(await savedCorrection()).toMatchObject({
      kind: "replace",
      startLine: 3,
      endLine: 3,
      note: "Spawn one at a time.",
      mockup: null,
    });
    await expect.element(page.getByText("Spawn one at a time.")).toBeVisible();
  });

  it("replaces a line with code", async () => {
    using _draft = freshDraft();
    await using _screen = await render(<Harness />);
    await correctLine("    spawnAll()");
    await page.getByRole("textbox", { name: "Code as you want it" }).fill("    spawnNext()");
    await page.getByRole("button", { name: "Add correction" }).click();

    expect(await savedCorrection()).toMatchObject({ kind: "replace", mockup: "    spawnNext()" });
    await expect.element(page.getByText("    spawnNext()").last()).toBeVisible();
  });

  it("deletes a line with a note", async () => {
    using _draft = freshDraft();
    await using _screen = await render(<Harness />);
    await correctLine("    spawnAll()");
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    await page.getByRole("textbox", { name: "Note for the agent" }).fill("Nothing spawns here.");
    await page.getByRole("button", { name: "Add correction" }).click();

    expect(await savedCorrection()).toMatchObject({
      kind: "delete",
      note: "Nothing spawns here.",
      mockup: null,
    });
    await expect.element(page.getByText(/^Delete, line 3/)).toBeVisible();
  });

  it("marks a moved correction in the code and an unplaced one in the review list", async () => {
    using _draft = freshDraft([arenaWith([correction("moved", 2, 2), correction("lost", 9, 9)])]);
    state.place = () => [
      {
        path: "src/Arena.kt",
        available: true,
        corrections: [
          { id: "moved", status: "moved", startLine: 3, endLine: 3, original: "    spawnAll()" },
          { id: "lost", status: "unplaced", startLine: 9, endLine: 9, original: null },
        ],
      },
    ];
    await using _screen = await render(<Harness />);
    await expect.element(page.getByText(/^Your correction, line 3/)).toBeVisible();
    await expect.element(page.getByText("Moved", { exact: true })).toBeVisible();
    await expect.element(page.getByText("Note lost")).not.toBeInTheDocument();

    await page.getByRole("button", { name: "Send review (2)" }).click();
    await expect.element(page.getByText("Not placed")).toBeVisible();
  });

  it("closes the pending review once it is sent, and shows it as sent", async () => {
    using _draft = freshDraft([arenaWith([correction("a", 3, 3)])]);
    await using _screen = await render(<Harness />);
    await page.getByRole("button", { name: "Send review (1)" }).click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Send review", exact: true })
      .click();

    await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
    await expect.element(page.getByRole("button", { name: "Review sent" })).toBeVisible();
  });

  it("offers no review to send before a correction is written", async () => {
    using _draft = freshDraft();
    await using _screen = await render(<Harness />);
    await expect.element(line("    spawnAll()")).toBeVisible();
    expect(page.getByRole("button", { name: /Send review/ }).query()).toBeNull();
  });
});
