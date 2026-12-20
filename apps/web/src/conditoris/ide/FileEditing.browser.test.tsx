import type { EnvironmentId } from "@t3tools/contracts";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "../../index.css";
import { render } from "../../../test/render";

const ARENA = ["class Arena {", "  fun open() {", "    spawnAll()", "  }", "}"].join("\n");

const state = vi.hoisted(() => ({
  dirty: false,
  changes: [] as Array<string>,
  saves: 0,
  toasts: [] as Array<{ title?: unknown; description?: unknown }>,
}));

vi.mock(import("~/components/ui/toast"), async (original) => ({
  ...(await original()),
  toastManager: {
    add: (toast: { title?: unknown; description?: unknown }) => {
      state.toasts.push(toast);
      return "toast";
    },
  } as never,
}));

vi.mock(import("~/components/files/projectFilesQueryState"), async (original) => ({
  ...(await original()),
  useProjectFileQuery: (() => ({
    data: { contents: ARENA, truncated: false },
    error: null,
    readError: null,
    isPending: false,
  })) as never,
}));
vi.mock(import("./useFileEdits"), () => ({
  useUnsaved: () => state.dirty,
  useFileEdits: () => ({
    dirty: state.dirty,
    change: (text: string) => void state.changes.push(text),
    save: async () => {
      state.saves += 1;
    },
  }),
}));
vi.mock(import("../corrections/correctionsApi"), () => ({
  correctionsApi: {
    draft: async () => null,
    save: async () => null,
    discard: async () => undefined,
    submit: async () => null,
    withdraw: async () => null,
    place: async () => ({ files: [] }),
    keepOriginals: async () => undefined,
  } as never,
}));

import { useCorrections } from "../corrections/useCorrections";
import { FileViewer } from "./FileViewer";

function Harness({
  editable,
  connect = null,
}: {
  readonly editable: boolean;
  readonly connect?: (() => Promise<string | null>) | null;
}) {
  const corrections = useCorrections({
    sessionId: null,
    folder: "D:/work/arena",
    worktree: null,
    changes: new Map(),
    connect,
  });
  return (
    <div style={{ height: 600, display: "flex" }}>
      <FileViewer
        environmentId={"env-1" as EnvironmentId}
        folder="D:/work/arena"
        tabs={["src/Arena.kt"]}
        active="src/Arena.kt"
        changes={new Map()}
        worktree={null}
        corrections={corrections}
        pull={null}
        reveal={null}
        editable={editable}
        onSelect={() => undefined}
        onClose={() => undefined}
        onOpenAt={() => undefined}
      />
    </div>
  );
}

const line = (text: string) => page.getByText(text, { exact: true });

function reset(dirty = false) {
  state.dirty = dirty;
  state.changes = [];
  state.saves = 0;
  state.toasts = [];
}

describe("Editing in the IDE", () => {
  it("types into the file and saves it with Ctrl+S", async () => {
    reset();
    await using _screen = await render(<Harness editable />);
    await line("    spawnAll()").click();
    await userEvent.keyboard("{End}x");
    await vi.waitFor(() => expect(state.changes.at(-1)).toContain("    spawnAll()x"));

    await userEvent.keyboard("{Control>}s{/Control}");
    await vi.waitFor(() => expect(state.saves).toBe(1));
  });

  it("keeps the file read-only where editing is off", async () => {
    reset();
    await using _screen = await render(<Harness editable={false} />);
    await line("    spawnAll()").click();
    await userEvent.keyboard("{End}x");
    await expect.element(line("    spawnAll()")).toBeVisible();
    expect(state.changes).toEqual([]);
  });

  it("marks a file with unsaved edits and holds corrections until it is saved", async () => {
    reset(true);
    await using _screen = await render(<Harness editable connect={async () => null} />);
    await expect.element(page.getByRole("img", { name: "Unsaved" })).toBeVisible();
    await expect
      .element(page.getByRole("button", { name: /^Correct line/ }))
      .not.toBeInTheDocument();
  });

  it("opens a session for a thread without one before taking a correction", async () => {
    reset();
    const connect = vi.fn(async () => null);
    await using _screen = await render(<Harness editable connect={connect} />);
    await line("    spawnAll()").click();
    await page.getByRole("button", { name: /^Correct line 3/ }).click();

    await expect.element(page.getByRole("textbox", { name: "Note for the agent" })).toBeVisible();
    expect(connect).toHaveBeenCalledOnce();
  });

  it("says why a thread can't take corrections when no session opens", async () => {
    reset();
    const connect = vi.fn(async () => "This folder has no repository with a GitHub origin.");
    await using _screen = await render(<Harness editable connect={connect} />);
    await line("    spawnAll()").click();
    await page.getByRole("button", { name: /^Correct line 3/ }).click();

    await vi.waitFor(() =>
      expect(state.toasts.at(-1)).toMatchObject({
        description: "This folder has no repository with a GitHub origin.",
      }),
    );
    await expect
      .element(page.getByRole("textbox", { name: "Note for the agent" }))
      .not.toBeInTheDocument();
  });

  it("offers no corrections without a session or a way to open one", async () => {
    reset();
    await using _screen = await render(<Harness editable />);
    await line("    spawnAll()").click();
    await expect
      .element(page.getByRole("button", { name: /^Correct line/ }))
      .not.toBeInTheDocument();
  });
});
