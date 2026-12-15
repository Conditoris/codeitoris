import { describe, expect, it, vi } from "vite-plus/test";

import { act, render } from "../../../test/render";
import { TREE_WIDTH, useIdeLayout } from "./ideLayout";
import { Splitter } from "./Splitter";

const STORAGE_KEY = "codeitoris.ideLayout";

function TreeColumn() {
  const { layout, resize } = useIdeLayout();
  return (
    <>
      <output>{layout.treeWidth}</output>
      <Splitter
        orientation="vertical"
        label="Resize files"
        value={layout.treeWidth}
        min={TREE_WIDTH.min}
        max={TREE_WIDTH.max}
        onMove={(delta) => resize("treeWidth", delta)}
      />
    </>
  );
}

describe("IDE layout drag", () => {
  it("keeps the width a drag reached after the pointer lets go", async () => {
    localStorage.removeItem(STORAGE_KEY);
    try {
      await using screen = await render(<TreeColumn />);
      const handle = screen.getByRole("separator", { name: "Resize files" }).element();
      const width = () => screen.container.querySelector("output")?.textContent;
      // Synthetic events have no active browser pointer to capture.
      using _capture = vi.spyOn(handle, "setPointerCapture").mockImplementation(() => {});
      const pointer = { bubbles: true, pointerId: 1, button: 0 };

      await act(() => {
        handle.dispatchEvent(new PointerEvent("pointerdown", { ...pointer, clientX: 300 }));
      });
      for (const clientX of [320, 340, 360]) {
        await act(() => {
          handle.dispatchEvent(new PointerEvent("pointermove", { ...pointer, clientX }));
        });
      }
      expect(width()).toBe("320");

      await act(() => {
        handle.dispatchEvent(new PointerEvent("pointerup", { ...pointer, clientX: 360 }));
      });
      expect(width()).toBe("320");
    } finally {
      localStorage.removeItem(STORAGE_KEY);
    }
  });
});
