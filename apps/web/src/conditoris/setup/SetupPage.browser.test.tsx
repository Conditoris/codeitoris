import type { CodeitorisStatus } from "@conditoris/client/localApi";
import type { AuthorisationView } from "@conditoris/client/setup";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "../../index.css";
import { render } from "../../../test/render";
import type { LinearLink } from "./setupModel";

const state = vi.hoisted(() => ({
  github: { state: "not-linked" } as AuthorisationView,
  linear: { state: "not-linked" } as LinearLink,
  githubFails: false,
  openExternal: vi.fn<(url: string) => Promise<void>>(async () => undefined),
}));

vi.mock(import("~/components/ui/sidebar"), async (original) => ({
  ...(await original()),
  SidebarInset: (({ children }: { children: ReactNode }) => <main>{children}</main>) as never,
}));
vi.mock(import("~/localApi"), async (original) => ({
  ...(await original()),
  ensureLocalApi: (() => ({ shell: { openExternal: state.openExternal } })) as never,
}));
vi.mock(import("./setupApi"), () => ({
  setupApi: {
    gitHub: async () => {
      if (state.githubFails) throw new Error("GitHub check failed");
      return state.github;
    },
    linear: async () => ({ tickets: [], ...state.linear }),
    startAppAuthorisation: async () => "https://github.com/login/oauth/authorize?state=s",
    openAccountLinks: async (provider: string) =>
      state.openExternal(`https://dash.example.com/account/links?provider=${provider}`),
  },
}));

import { useCodeitorisStatusStore } from "../codeitorisStatusStore";
import { readSetupMemory } from "./setupMemory";
import { SetupPage } from "./SetupPage";
import { useSetupStore } from "./setupStore";

const signedIn: CodeitorisStatus = {
  backendUrl: "https://backend.example.com",
  account: {
    state: "signed-in",
    session: {
      id: "s1",
      deviceLabel: "desk",
      createdAt: "2026-01-01T00:00:00.000Z",
      lastUsedAt: "2026-01-01T00:00:00.000Z",
      member: { id: "m1", accountId: "a1", displayName: "Rosa" },
    },
  },
  reachability: { reachable: true, checkedAt: "2026-01-01T00:00:00.000Z" },
  signIn: { phase: "idle" },
};

function resetState() {
  state.github = { state: "not-linked" };
  state.linear = { state: "not-linked" };
  state.githubFails = false;
  state.openExternal.mockClear();
  localStorage.clear();
  useSetupStore.getState().reset();
  useCodeitorisStatusStore.setState({ status: signedIn, loadError: null });
}

describe("SetupPage", () => {
  it("ticks GitHub by itself once the link appears, then offers the App", async () => {
    resetState();
    await using _screen = await render(<SetupPage />, { router: "/setup" });
    await userEvent.click(page.getByRole("button", { name: "Link GitHub" }));
    await vi.waitFor(() =>
      expect(state.openExternal).toHaveBeenCalledWith(
        "https://dash.example.com/account/links?provider=github",
      ),
    );
    await expect.element(page.getByText(/Finish in your browser/)).toBeVisible();

    state.github = { state: "not-authorised", linkedLogin: "rosa" };
    await expect.element(page.getByText("@rosa"), { timeout: 8_000 }).toBeVisible();
    await userEvent.click(page.getByRole("button", { name: "Authorise" }));
    await vi.waitFor(() =>
      expect(state.openExternal).toHaveBeenLastCalledWith(
        "https://github.com/login/oauth/authorize?state=s",
      ),
    );
  });

  it("shows which GitHub and Linear accounts are linked", async () => {
    resetState();
    state.github = { state: "not-authorised", linkedLogin: "rosa-gh" };
    state.linear = { state: "ready", linkedHandle: "rosa.l", linkedName: "Rosa Lind" };
    await using _screen = await render(<SetupPage />, { router: "/setup" });
    await expect.element(page.getByText("@rosa-gh")).toBeVisible();
    await expect.element(page.getByText("Rosa Lind")).toBeVisible();
    await expect.element(page.getByText("@rosa.l")).toBeVisible();
  });

  it("remembers a skip, so the next sign-in does not ask again", async () => {
    resetState();
    state.github = { state: "ready", linkedLogin: "rosa", authorisedLogin: "rosa" };
    await using _screen = await render(<SetupPage />, { router: "/setup" });
    await expect.element(page.getByText("Authorised as @rosa")).toBeVisible();
    await userEvent.click(page.getByRole("button", { name: "Skip for now" }));
    expect(readSetupMemory({ backendUrl: "https://backend.example.com", memberId: "m1" })).toEqual({
      done: ["github", "app"],
    });
  });

  it("does not remember a skip while a check failed", async () => {
    resetState();
    state.githubFails = true;
    await using _screen = await render(<SetupPage />, { router: "/setup" });
    await expect.element(page.getByText("Couldn't check").first()).toBeVisible();
    await userEvent.click(page.getByRole("button", { name: "Skip for now" }));
    expect(
      readSetupMemory({ backendUrl: "https://backend.example.com", memberId: "m1" }),
    ).toBeNull();
  });
});
