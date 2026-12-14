import type { CodeitorisStatus } from "@conditoris/client/localApi";
import { createMemoryHistory } from "@tanstack/react-router";
import { WS_METHODS } from "@t3tools/contracts";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import type * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import { describe, expect, it, vi } from "vite-plus/test";
import { cdp, page, userEvent } from "vite-plus/test/browser";

import "../../index.css";
import { AppRoot } from "~/AppRoot";
// The route loads ChatView lazily, and its first transform takes several seconds.
import "~/components/ChatView";
import { __setClientSettingsForTests } from "~/hooks/useSettings";
import { getRouter } from "~/router";

import {
  ENVIRONMENT_ID,
  answerRpc,
  dispatchedCommands,
  installFakeEnvironment,
  threadWithHistory,
  type FakeDriver,
} from "../../../test/fakeEnvironment";
import { render } from "../../../test/render";

const state = vi.hoisted(() => ({ starts: [] as unknown[] }));

vi.mock(
  "../../../../../packages/client-runtime/src/connection/driver.ts",
  async (importOriginal) => {
    const [actual, { fakeDriver }, Layer] = await Promise.all([
      importOriginal<{ readonly ConnectionDriver: Context.Key<unknown, FakeDriver> }>(),
      import("../../../test/fakeEnvironment"),
      import("effect/Layer"),
    ]);
    return { ...actual, layer: Layer.succeed(actual.ConnectionDriver, fakeDriver) };
  },
);
vi.mock(import("~/rpc/requestLatencyState"), async (original) => ({
  ...(await original()),
  trackRpcRequestSent: () => {},
}));
// The app's poller would ask the backend whether the member deploys, and there is none here.
vi.mock(import("../deploy/pendingActionsStore"), async (original) => ({
  ...(await original()),
  usePendingActionsPolling: () => undefined,
}));
vi.mock(import("./hotfixApi"), async () => {
  const { sampleHotfix } = await import("./hotfixStub");
  const building = sampleHotfix("fixing", { id: "hf-7" });
  return {
    hotfixApi: {
      hotfixes: async () => [],
      hotfix: async () => building,
      start: async (request) => {
        state.starts.push(request);
        return building;
      },
      deploy: async () => building,
      cancel: async () => building,
      rollBack: async () => {
        throw new Error("not in this test");
      },
      action: async () => {
        throw new Error("not in this test");
      },
      confirm: async () => {
        throw new Error("not in this test");
      },
    },
  };
});

import { useCodeitorisStatusStore } from "../codeitorisStatusStore";
import { usePendingActionsStore } from "../deploy/pendingActionsStore";
import { useHotfixAccessStore } from "./hotfixAccess";
import { useHotfixChats } from "./hotfixChats";

const PNG = Uint8Array.from(
  atob(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  ),
  (char) => char.charCodeAt(0),
);
const MEMBER = "m-you";
const insertText = (text: string) => cdp().send("Input.insertText", { text });

function acceptAttachmentUploads(): Disposable {
  const mint = answerRpc(WS_METHODS.attachmentsCreateUploadUrl, () =>
    Effect.succeed({ attachmentId: "upload-1", relativeUrl: "/upload", expiresAt: 0 }),
  );
  const verify = answerRpc(WS_METHODS.assetsCreateUrl, () =>
    Effect.succeed({ relativeUrl: "/upload-1", expiresAt: 0 }),
  );
  const status = vi.spyOn(XMLHttpRequest.prototype, "status", "get").mockReturnValue(200);
  const send = vi.spyOn(XMLHttpRequest.prototype, "send").mockImplementation(function (
    this: XMLHttpRequest,
  ) {
    queueMicrotask(() => this.dispatchEvent(new ProgressEvent("load")));
  });
  return {
    [Symbol.dispose]: () => {
      send.mockRestore();
      status.mockRestore();
      mint[Symbol.dispose]();
      verify[Symbol.dispose]();
    },
  };
}

function member({ deploy = true, reachable = true } = {}) {
  state.starts = [];
  useHotfixChats.setState({ links: {} });
  useCodeitorisStatusStore.setState({
    status: {
      backendUrl: "https://backend.example.com",
      account: { state: "signed-in", session: { member: { id: MEMBER } } },
      reachability: { reachable, checkedAt: "2026-01-01T00:00:00.000Z" },
      signIn: { phase: "idle" },
    } as unknown as CodeitorisStatus,
    loadError: null,
    // The app polls a local status API the test does not serve.
    refresh: async () => undefined,
  });
  usePendingActionsStore.setState({ deployer: deploy, deployerCheckedAt: 0 });
  useHotfixAccessStore.setState({
    member: MEMBER,
    // Never stale, so nothing reloads it from a backend the test does not have.
    loadedAt: Number.MAX_SAFE_INTEGER,
    access: {
      networks: [{ slug: "alpha", displayName: "Alpha", capability: "deploy" }] as never,
      repos: [{ name: "acme/claims", project: "alpha" }],
      folderRepos: [{ folder: "/workspace/render", name: "acme/claims" }],
    },
  });
}

async function openChat(name: string) {
  const thread = threadWithHistory(name, 1);
  const environment = installFakeEnvironment([thread], { acceptCommands: true });
  await page.viewport(1400, 900);
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const router = getRouter(
    createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/${thread.id}`] }),
  );
  await router.load();
  const app = await render(<AppRoot router={router} />, { router: false });
  await expect.element(page.getByText(`Answer 0 for ${thread.id}.`)).toBeVisible();
  const editor = page.getByRole("textbox", { name: `Message ${thread.title}`, exact: true });
  return {
    editor,
    write: async (text: string, { image = false } = {}) => {
      await userEvent.click(editor);
      if (image) {
        const clipboardData = new DataTransfer();
        clipboardData.items.add(new File([PNG], "shot.png", { type: "image/png" }));
        editor
          .element()
          .dispatchEvent(
            new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }),
          );
        await expect.element(page.getByRole("img", { name: "shot.png" })).toBeVisible();
      }
      await insertText(text);
    },
    [Symbol.asyncDispose]: async () => {
      await app[Symbol.asyncDispose]();
      environment[Symbol.dispose]();
    },
  };
}

const messages = () =>
  dispatchedCommands().filter((command) => command.type === "message.dispatch");
const askWindow = () => page.getByRole("dialog");

describe("the hotfix keyword in a chat", () => {
  it("runs the message in the chat, once and with its image, when the person says so", async () => {
    member();
    await using chat = await openChat("hotfix-run-in-chat");
    using _uploads = acceptAttachmentUploads();
    await chat.write("hotfix the claims check", { image: true });
    await expect.element(page.getByText("Sends as a hotfix")).toBeVisible();
    if (import.meta.env.VITE_HOTFIX_SHOTS === "1") {
      await page.screenshot({ path: "__screenshots__/hotfix/12-chat-hint.png" });
    }
    await userEvent.keyboard("{Enter}");
    await expect.element(askWindow().getByText("Start a hotfix")).toBeVisible();
    await expect
      .element(askWindow().getByLabelText("What is broken"))
      .toHaveValue("hotfix the claims check");
    if (import.meta.env.VITE_HOTFIX_SHOTS === "1") {
      await page.screenshot({ path: "__screenshots__/hotfix/13-chat-ask.png" });
    }
    expect(messages()).toEqual([]);
    await userEvent.click(askWindow().getByRole("button", { name: "Run in chat instead" }));
    await vi.waitFor(() =>
      expect(messages()).toEqual([
        expect.objectContaining({
          text: "hotfix the claims check",
          attachments: [expect.objectContaining({ type: "image", id: "upload-1" })],
        }),
      ]),
    );
    expect(state.starts).toEqual([]);
  });

  it("sends the message as written when the window is closed with Escape", async () => {
    member();
    await using chat = await openChat("hotfix-escape");
    await chat.write("can you quickly fix the spawn");
    await userEvent.keyboard("{Enter}");
    await expect.element(askWindow()).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() =>
      expect(messages()).toEqual([
        expect.objectContaining({ text: "can you quickly fix the spawn" }),
      ]),
    );
    // The next message lands second only if nothing sent the first one again.
    await chat.write("thanks");
    await userEvent.keyboard("{Enter}");
    await vi.waitFor(() => expect(messages()).toHaveLength(2));
    expect(messages().map((message) => (message as { text: string }).text)).toEqual([
      "can you quickly fix the spawn",
      "thanks",
    ]);
  });

  it("starts the hotfix and sends the brief, once, into this chat", async () => {
    member();
    await using chat = await openChat("hotfix-start");
    await chat.write("Hotfix: claims work during events");
    await userEvent.keyboard("{Enter}");
    await userEvent.click(askWindow().getByRole("button", { name: "Start the hotfix" }));
    await vi.waitFor(() => expect(messages()).toHaveLength(1));
    const text = (messages()[0] as { text: string }).text;
    expect(text).toContain("Hotfix: claims work during events");
    expect(text).toContain("This chat is hotfix `hf-7` for alpha production.");
    expect(text).toContain("Branch `hotfix/alpha-2026.12.09-1-1` in `acme/claims`");
    expect(text).toContain("It starts at `4f1c2a9e0b7d`");
    expect(text).toContain("Open the fix as a pull request into that branch");
    expect(state.starts).toEqual([
      {
        network: "alpha",
        broken: "Hotfix: claims work during events",
        repos: ["acme/claims"],
        thread: "hotfix-start",
      },
    ]);
    await expect.element(page.getByText("Hotfix", { exact: true })).toBeVisible();
    if (import.meta.env.VITE_HOTFIX_SHOTS === "1") {
      await page.screenshot({ path: "__screenshots__/hotfix/14-chat-pill.png" });
    }

    // A chat that already is a hotfix doesn't ask again.
    await chat.write("another hotfix thought");
    await userEvent.keyboard("{Enter}");
    await vi.waitFor(() => expect(messages()).toHaveLength(2));
    expect(askWindow().query()).toBeNull();
  });

  it("sends at once without deploy", async () => {
    member({ deploy: false });
    await using chat = await openChat("hotfix-no-deploy");
    await chat.write("hotfix the claims check");
    expect(page.getByText("Sends as a hotfix").query()).toBeNull();
    await userEvent.keyboard("{Enter}");
    await vi.waitFor(() => expect(messages()).toHaveLength(1));
    expect(askWindow().query()).toBeNull();
  });

  it("sends at once while the backend is down", async () => {
    member({ reachable: false });
    await using chat = await openChat("hotfix-backend-down");
    await chat.write("hotfix the claims check");
    await userEvent.keyboard("{Enter}");
    await vi.waitFor(() => expect(messages()).toHaveLength(1));
    expect(askWindow().query()).toBeNull();
  });

  it("ignores the word inside inline code", async () => {
    member();
    await using chat = await openChat("hotfix-inline-code");
    await chat.write("rename `hotfix` to patch");
    await userEvent.keyboard("{Enter}");
    await vi.waitFor(() => expect(messages()).toHaveLength(1));
    expect(askWindow().query()).toBeNull();
  });
});
