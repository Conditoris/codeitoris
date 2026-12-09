import type { CodeitorisStatus } from "@conditoris/client/localApi";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "../index.css";
import { render } from "../../test/render";

const state = vi.hoisted(() => ({
  status: null as CodeitorisStatus | null,
  openExternal: vi.fn<(url: string) => Promise<void>>(async () => undefined),
  startSignIn: vi.fn<() => Promise<CodeitorisStatus>>(),
  setBackendUrl: vi.fn<(url: string | null) => Promise<CodeitorisStatus>>(),
}));

vi.mock(import("./codeitorisApi"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    codeitorisApi: {
      ...actual.codeitorisApi,
      status: async () => {
        if (state.status === null) throw new Error("not ready");
        return state.status;
      },
      startSignIn: () => state.startSignIn(),
      setBackendUrl: (url: string | null) => state.setBackendUrl(url),
      sessions: async () => [],
    },
  };
});
vi.mock(import("~/localApi"), async (original) => ({
  ...(await original()),
  ensureLocalApi: (() => ({ shell: { openExternal: state.openExternal } })) as never,
}));
vi.mock(import("~/components/ui/sidebar"), async (original) => ({
  ...(await original()),
  SidebarInset: (({ children }: { children: ReactNode }) => <main>{children}</main>) as never,
}));
vi.mock(import("~/components/settings/settingsLayout"), async (original) => ({
  ...(await original()),
  SettingsRow: (({
    title,
    description,
    status,
    control,
  }: {
    title: ReactNode;
    description?: ReactNode;
    status?: ReactNode;
    control?: ReactNode;
  }) => (
    <div>
      <h3>{title}</h3>
      <p>{description}</p>
      {status}
      {control}
    </div>
  )) as never,
}));

import { CodeitorisPage } from "./CodeitorisPage";
import { useCodeitorisStatusStore } from "./codeitorisStatusStore";
import { StatusPill } from "./StatusPill";
import type { ConnectionGlyph, ConnectionTone } from "./connectionPresentation";

const BACKEND = "https://backend.example.com";
const signedOut: CodeitorisStatus = {
  backendUrl: BACKEND,
  account: { state: "signed-out", endedReason: null },
  reachability: { reachable: true, checkedAt: "2026-01-01T00:00:00.000Z" },
  signIn: { phase: "idle" },
};

async function renderPage(status: CodeitorisStatus) {
  state.status = status;
  state.openExternal.mockClear();
  state.startSignIn.mockClear();
  state.setBackendUrl.mockClear();
  useCodeitorisStatusStore.setState({
    status: null,
    loadError: null,
    pending: null,
    actionError: null,
    machines: { kind: "loading" },
  });
  return render(<CodeitorisPage />);
}

describe("CodeitorisPage", () => {
  it("offers only the address field when no backend is set", async () => {
    await using _screen = await renderPage({ ...signedOut, backendUrl: null, reachability: null });
    await expect.element(page.getByText("Not connected", { exact: true })).toBeVisible();
    await expect.element(page.getByRole("textbox", { name: "Backend address" })).toHaveValue("");
    expect(page.getByRole("button", { name: "Sign in" }).query()).toBeNull();
  });

  it("saves the address from the keyboard", async () => {
    state.setBackendUrl.mockResolvedValue(signedOut);
    await using _screen = await renderPage({ ...signedOut, backendUrl: null, reachability: null });
    const field = page.getByRole("textbox", { name: "Backend address" });
    await userEvent.click(field);
    await userEvent.keyboard(`${BACKEND}{Enter}`);
    expect(state.setBackendUrl).toHaveBeenCalledWith(BACKEND);
    await expect.element(page.getByRole("button", { name: "Sign in" })).toBeVisible();
  });

  it("opens the browser on sign-in and offers to open it again", async () => {
    const waiting: CodeitorisStatus = {
      ...signedOut,
      signIn: {
        phase: "waiting",
        authorizeUrl: "https://platform.example.com/authorize?x=1",
        expiresAt: "2026-01-01T00:05:00.000Z",
      },
    };
    state.startSignIn.mockResolvedValue(waiting);
    await using _screen = await renderPage(signedOut);
    const signIn = page.getByRole("button", { name: "Sign in" });
    await expect.element(signIn).toBeVisible();
    signIn.element().focus();
    await userEvent.keyboard("{Enter}");
    await vi.waitFor(() =>
      expect(state.openExternal).toHaveBeenCalledWith("https://platform.example.com/authorize?x=1"),
    );
    await expect.element(page.getByText("Connecting", { exact: true })).toBeVisible();
    await userEvent.click(page.getByRole("button", { name: "Open the browser again" }));
    expect(state.openExternal).toHaveBeenCalledTimes(2);
  });

  it("shows a failed sign-in with its reason and a retry", async () => {
    await using _screen = await renderPage({
      ...signedOut,
      signIn: {
        phase: "failed",
        reason: "port-unavailable",
        message: "Port 53682 is already in use.",
      },
    });
    await expect.element(page.getByText("Port 53682 is already in use.")).toBeVisible();
    state.startSignIn.mockResolvedValue(signedOut);
    await userEvent.click(page.getByRole("alert").getByRole("button", { name: "Try again" }));
    expect(state.startSignIn).toHaveBeenCalledOnce();
  });

  it("explains a session the backend ended and keeps work safe", async () => {
    await using _screen = await renderPage({
      ...signedOut,
      account: {
        state: "signed-out",
        endedReason: "This machine was signed out from another device.",
      },
    });
    await expect.element(page.getByText("Signed out", { exact: true })).toBeVisible();
    await expect
      .element(
        page.getByText(/signed out from another device\. Your threads and drafts are untouched/),
      )
      .toBeVisible();
  });

  it("marks shown data as old while the backend is unreachable", async () => {
    await using _screen = await renderPage({
      ...signedOut,
      account: { state: "signed-in", session: null },
      reachability: {
        reachable: false,
        message: "The backend did not answer.",
        checkedAt: "2026-01-01T12:05:00.000Z",
        lastReachableAt: "2026-01-01T12:00:00.000Z",
      },
    });
    await expect.element(page.getByText("Unreachable", { exact: true })).toBeVisible();
    await expect.element(page.getByText(/last answered 5 minutes ago/)).toBeVisible();
    await expect.element(page.getByRole("button", { name: "Sign out" })).toBeVisible();
  });
});

function srgb(color: string, over: string): [number, number, number] {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1;
  const context = canvas.getContext("2d")!;
  context.fillStyle = over;
  context.fillRect(0, 0, 1, 1);
  context.fillStyle = color;
  context.fillRect(0, 0, 1, 1);
  const [r = 0, g = 0, b = 0] = context.getImageData(0, 0, 1, 1).data;
  return [r, g, b];
}

function luminance([r, g, b]: [number, number, number]) {
  const channel = (value: number) => {
    const c = value / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function contrast(a: [number, number, number], b: [number, number, number]) {
  const [light, dark] = [luminance(a), luminance(b)].toSorted((x, y) => y - x);
  return (light! + 0.05) / (dark! + 0.05);
}

describe("StatusPill", () => {
  const tones: ReadonlyArray<[ConnectionTone, ConnectionGlyph]> = [
    ["neutral", "not-started"],
    ["info", "in-progress"],
    ["success", "done"],
    ["warning", "attention"],
    ["error", "ended"],
  ];

  it.each(["light", "dark"] as const)(
    "keeps text readable on every tone in the %s theme",
    async (theme) => {
      document.documentElement.classList.toggle("dark", theme === "dark");
      try {
        await using screen = await render(
          <div className="bg-background p-2">
            {tones.map(([tone, glyph]) => (
              <StatusPill key={tone} tone={tone} glyph={glyph} label={tone} />
            ))}
          </div>,
          { router: false },
        );
        const surface = getComputedStyle(screen.container.firstElementChild!).backgroundColor;
        const ratios = Object.fromEntries(
          Array.from(screen.container.querySelectorAll<HTMLElement>("[data-tone]"), (pill) => {
            const style = getComputedStyle(pill);
            const fill = srgb(style.backgroundColor, surface);
            const text = srgb(style.color, surface);
            return [pill.dataset.tone, Math.round(contrast(fill, text) * 100) / 100];
          }),
        );
        for (const ratio of Object.values(ratios)) expect(ratio).toBeGreaterThanOrEqual(4.5);
      } finally {
        document.documentElement.classList.remove("dark");
      }
    },
  );
});
