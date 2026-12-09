import { describe, expect, it, vi } from "vite-plus/test";

import { render } from "../../../test/render";
import type { IdeAction } from "./ideKeymap";
import { useIdeKeymap } from "./useIdeKeymap";

function Harness({ run }: { readonly run: (action: IdeAction) => boolean }) {
  useIdeKeymap(run);
  return (
    <div>
      <button type="button" data-testid="plain">
        Plain
      </button>
      <input data-testid="input" />
      <textarea data-testid="textarea" />
      <div data-testid="editable" contentEditable suppressContentEditableWarning>
        text
      </div>
      <div ref={(element) => element?.classList.add("xterm")}>
        <span data-testid="terminal" tabIndex={-1}>
          $
        </span>
      </div>
    </div>
  );
}

const press = (target: Element, init: KeyboardEventInit) =>
  target.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init }));

const recentFiles = { key: "e", code: "KeyE", ctrlKey: true };
const shift = { key: "Shift", code: "ShiftLeft", shiftKey: true };

describe("IDE keymap targets", () => {
  it("handles keys pressed outside fields", async () => {
    const run = vi.fn((_action: IdeAction) => true);
    await using screen = await render(<Harness run={run} />);
    const plain = screen.container.querySelector('[data-testid="plain"]')!;
    press(plain, recentFiles);
    press(plain, shift);
    press(plain, shift);
    expect(run.mock.calls.map(([action]) => action)).toEqual(["recentFiles", "searchEverywhere"]);
  });

  it.each(["input", "textarea", "editable", "terminal"])(
    "leaves keys typed in %s alone, the double Shift included",
    async (id) => {
      const run = vi.fn((_action: IdeAction) => true);
      await using screen = await render(<Harness run={run} />);
      const target = screen.container.querySelector(`[data-testid="${id}"]`)!;
      press(target, recentFiles);
      press(target, shift);
      press(target, shift);
      expect(run).not.toHaveBeenCalled();
    },
  );
});
