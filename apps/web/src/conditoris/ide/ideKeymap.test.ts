import { describe, expect, it } from "vite-plus/test";

import { actionFor, createDoubleShift, IDE_KEYMAP } from "./ideKeymap";

const key = (
  value: string,
  modifiers: Partial<{
    ctrlKey: boolean;
    metaKey: boolean;
    shiftKey: boolean;
    altKey: boolean;
  }> = {},
) => ({ key: value, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...modifiers });

describe("IDE keymap", () => {
  it("maps IntelliJ's keys to page actions", () => {
    expect(actionFor(key("N", { ctrlKey: true, shiftKey: true }), false)).toBe("goToFile");
    expect(actionFor(key("e", { ctrlKey: true }), false)).toBe("recentFiles");
    expect(actionFor(key("1", { altKey: true }), false)).toBe("toggleTree");
    expect(actionFor(key("F12", { altKey: true }), false)).toBe("toggleTerminal");
    expect(actionFor(key("F4", { ctrlKey: true }), false)).toBe("closeTab");
    expect(actionFor(key("ArrowLeft", { altKey: true }), false)).toBe("previousTab");
    expect(actionFor(key("Escape"), false)).toBe("focusEditor");
  });

  it("reads Cmd as Ctrl on macOS", () => {
    expect(actionFor(key("e", { metaKey: true }), true)).toBe("recentFiles");
    expect(actionFor(key("e", { ctrlKey: true }), true)).toBeNull();
  });

  it("leaves keys upstream keeps to upstream", () => {
    expect(actionFor(key("b", { ctrlKey: true }), false)).toBeNull();
    expect(actionFor(key("k", { ctrlKey: true }), false)).toBeNull();
    expect(actionFor(key("n", { ctrlKey: true }), false)).toBeNull();
  });

  it("names what each colliding key collides with", () => {
    const collisions = IDE_KEYMAP.filter((binding) => binding.collision !== null);
    expect(collisions.map((binding) => binding.shortcut)).toEqual(
      expect.arrayContaining(["Ctrl+B", "Ctrl+Shift+N", "Ctrl+F4", "Alt+Left", "Ctrl+Tab"]),
    );
    expect(IDE_KEYMAP.find((binding) => binding.shortcut === "Ctrl+B")?.collision?.winner).toBe(
      "upstream",
    );
  });

  it("detects Shift pressed twice on its own", () => {
    let now = 0;
    const doubleShift = createDoubleShift(() => now);
    expect(doubleShift(key("Shift", { shiftKey: true }))).toBe(false);
    now = 200;
    expect(doubleShift(key("Shift", { shiftKey: true }))).toBe(true);
  });

  it("ignores Shift used for capitals or held down", () => {
    let now = 0;
    const doubleShift = createDoubleShift(() => now);
    doubleShift(key("Shift", { shiftKey: true }));
    doubleShift(key("A", { shiftKey: true }));
    now = 100;
    expect(doubleShift(key("Shift", { shiftKey: true }))).toBe(false);
    now = 1000;
    expect(doubleShift({ ...key("Shift", { shiftKey: true }), repeat: true })).toBe(false);
    now = 2000;
    expect(doubleShift(key("Shift", { shiftKey: true }))).toBe(false);
  });
});
