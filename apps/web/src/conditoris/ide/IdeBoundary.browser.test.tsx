import { describe, expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import "../../index.css";
import { render } from "../../../test/render";
import { IdeBoundary } from "./IdePage";

function Broken(): never {
  throw new Error("The tree model failed.");
}

describe("IDE page fallback", () => {
  it("offers the chat view when the page fails to render", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await using _screen = await render(
      <IdeBoundary
        chatLink={<a href="/env/t1">Open this session in the chat view</a>}
        resetKeys={[]}
      >
        <Broken />
      </IdeBoundary>,
    );
    await expect.element(page.getByText("The IDE page hit a problem")).toBeVisible();
    await expect
      .element(page.getByRole("link", { name: "Open this session in the chat view" }))
      .toHaveAttribute("href", "/env/t1");
    quiet.mockRestore();
  });

  it("renders the page when nothing fails", async () => {
    await using _screen = await render(
      <IdeBoundary chatLink={null} resetKeys={[]}>
        <p>Sessions</p>
      </IdeBoundary>,
    );
    await expect.element(page.getByText("Sessions")).toBeVisible();
  });
});
