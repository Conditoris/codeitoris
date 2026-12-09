import { describe, expect, it, vi } from "vite-plus/test";

import "../../index.css";
import { render } from "../../../test/render";
import { IdePage } from "./IdePage";

vi.mock(import("~/state/entities"), async (original) => ({
  ...(await original()),
  useVisibleThreadShells: (() => {
    throw new Error("The thread store failed.");
  }) as never,
}));

// The test router has only a root route, so the page renders at "/" with its search.
describe("IDE page fallback", () => {
  it("switches to the session's chat when the page crashes", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await using screen = await render(<IdePage />, { router: "/?env=e1&thread=t1" });
    await vi.waitFor(() => expect(screen.router?.state.location.pathname).toBe("/e1/t1"));
    quiet.mockRestore();
  });

  it("switches to the start page when no session is open", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await using screen = await render(<IdePage />, { router: "/?env=e1" });
    await vi.waitFor(() => expect(screen.router?.state.location.searchStr).toBe(""));
    quiet.mockRestore();
  });
});
