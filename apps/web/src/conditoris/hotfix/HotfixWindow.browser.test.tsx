import type { ConfirmRequest, PendingActionView } from "@conditoris/client/deploy";
import type { HotfixView } from "@conditoris/client/hotfix";
import type { CodeitorisStatus } from "@conditoris/client/localApi";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "../../index.css";
import { render } from "../../../test/render";
import type { HotfixApi } from "./hotfixApi";

const state = vi.hoisted(() => ({
  hotfixes: [] as HotfixView[],
  actions: new Map<string, PendingActionView>(),
  calls: [] as string[],
  confirms: [] as ConfirmRequest[],
}));

vi.mock(import("./hotfixApi"), () => {
  const find = (id: string) => {
    const hotfix = state.hotfixes.find((candidate) => candidate.id === id);
    if (hotfix === undefined) throw new Error(`No hotfix ${id}.`);
    return hotfix;
  };
  const api: HotfixApi = {
    hotfixes: async () => state.hotfixes,
    hotfix: async (id) => find(id),
    start: async (request) => {
      state.calls.push(`start ${JSON.stringify(request)}`);
      const hotfix = sampleHotfix("building", { id: "hf-new", broken: request.broken });
      state.hotfixes = [hotfix, ...state.hotfixes];
      return hotfix;
    },
    deploy: async (id, request) => {
      state.calls.push(`deploy ${id} ${JSON.stringify(request)}`);
      return find(id);
    },
    cancel: async (id) => {
      state.calls.push(`cancel ${id}`);
      return find(id);
    },
    rollBack: async (id) => {
      state.calls.push(`rollBack ${id}`);
      return state.actions.get("rollback")!;
    },
    action: async (id) => [...state.actions.values()].find((action) => action.id === id)!,
    confirm: async (id, request) => {
      state.confirms.push(request);
      return [...state.actions.values()].find((action) => action.id === id)!;
    },
  };
  return { hotfixApi: api };
});

import { useCodeitorisStatusStore } from "../codeitorisStatusStore";
import { usePendingActionsStore } from "../deploy/pendingActionsStore";
import { SAMPLE_VIEWER_ID } from "../deploy/deployStub";
import { useHotfixAccessStore } from "./hotfixAccess";
import { sampleAction, sampleHotfix } from "./hotfixStub";
import { HotfixButton } from "./HotfixButton";
import { HotfixWindow } from "./HotfixWindow";

// Opt in, since only a person looking at the windows needs these. They land in the ignored __screenshots__.
const SHOTS = import.meta.env.VITE_HOTFIX_SHOTS === "1";

async function setUp(hotfixes: HotfixView[] = []) {
  if (SHOTS) await page.viewport(1280, 900);
  state.hotfixes = hotfixes;
  state.actions = new Map();
  state.calls = [];
  state.confirms = [];
  useCodeitorisStatusStore.setState({
    status: {
      backendUrl: "https://backend.example.com",
      account: { state: "signed-in", session: { member: { id: SAMPLE_VIEWER_ID } } },
      reachability: { reachable: true, checkedAt: "2026-01-01T00:00:00.000Z" },
      signIn: { phase: "idle" },
    } as unknown as CodeitorisStatus,
    loadError: null,
  });
  usePendingActionsStore.setState({ deployer: true, deployerCheckedAt: 0 });
  useHotfixAccessStore.setState({
    member: SAMPLE_VIEWER_ID,
    // Never stale, so nothing reloads it from a backend the test does not have.
    loadedAt: Number.MAX_SAFE_INTEGER,
    access: {
      networks: [
        { slug: "alpha", displayName: "Alpha", capability: "deploy" },
        { slug: "beta", displayName: "Beta", capability: "deploy" },
      ] as never,
      repos: [
        { name: "acme/claims", project: "alpha" },
        { name: "acme/shared", project: "global" },
      ],
      folderRepos: [],
    },
  });
}

const dialog = () => page.getByRole("dialog");
const shot = async (name: string) => {
  if (SHOTS)
    await page.screenshot({ path: `__screenshots__/hotfix/${name}.png`, element: dialog() });
};

const open = (id: string | null) =>
  render(<HotfixWindow hotfixId={id} open onClose={() => undefined} />, { router: "/" });

describe("HotfixWindow", () => {
  it("asks what is broken and where when no hotfix runs", async () => {
    await setUp();
    await using _ = await open(null);
    await expect.element(dialog().getByText("Start a hotfix")).toBeVisible();
    await expect.element(dialog().getByLabelText("Network")).toBeVisible();
    await userEvent.fill(dialog().getByLabelText("What is broken"), "Claims work during events");
    await shot("01-start");
    await userEvent.click(dialog().getByRole("button", { name: "Start the hotfix" }));
    await expect.element(dialog().getByText("Pick the network it is broken on.")).toBeVisible();
    expect(state.calls).toEqual([]);
  });

  it("starts from a pull request and shows the build", async () => {
    await setUp();
    await using _ = await open(null);
    await userEvent.fill(dialog().getByLabelText("What is broken"), "Claims work during events");
    await userEvent.click(dialog().getByLabelText("Network"));
    await userEvent.click(page.getByRole("option", { name: "Alpha" }));
    await userEvent.fill(
      dialog().getByLabelText("Pull request, if there is one"),
      "https://github.com/acme/claims/pull/46",
    );
    await userEvent.click(dialog().getByRole("button", { name: "Start the hotfix" }));
    await expect
      .element(dialog().getByText("hotfix/alpha-2026.12.09-1-1 in acme/claims"))
      .toBeVisible();
    expect(state.calls).toEqual([
      `start ${JSON.stringify({ network: "alpha", broken: "Claims work during events", pull: "acme/claims#46" })}`,
    ]);
    await shot("02-building");
  });

  it("shows the running hotfix when it opens again", async () => {
    await setUp([sampleHotfix("ready")]);
    await using _ = await open(null);
    await expect.element(dialog().getByText("Low risk")).toBeVisible();
    await expect.element(dialog().getByText("Start another hotfix")).toBeVisible();
  });

  it("suggests staging, and asks why when it is skipped", async () => {
    await setUp([sampleHotfix("ready")]);
    await using _ = await open("hf-1");
    await expect.element(dialog().getByText("Suggested")).toBeVisible();
    await expect.element(dialog().getByText("You can approve this on your own.")).toBeVisible();
    await shot("03-ready-low");
    await userEvent.click(dialog().getByText("Skip staging"));
    const deploy = dialog().getByRole("button", { name: "Deploy hotfix" });
    await expect.element(deploy).toBeDisabled();
    await userEvent.fill(dialog().getByLabelText("Why skip it"), "Event starts in five minutes");
    await shot("04-ready-skip");
    await userEvent.click(deploy);
    await vi.waitFor(() =>
      expect(state.calls).toEqual([
        `deploy hf-1 ${JSON.stringify({ skipStaging: "Event starts in five minutes" })}`,
      ]),
    );
  });

  it("needs two people for a risky fix, staging or not", async () => {
    await setUp([sampleHotfix("ready", { risky: true })]);
    await using _ = await open("hf-1");
    await expect.element(dialog().getByText("Risky")).toBeVisible();
    await expect.element(dialog().getByText("Two people have to approve this.")).toBeVisible();
    await shot("05-ready-risky");
  });

  it("approves with the hash on screen and the typed environment", async () => {
    const action = sampleAction({ id: "act-1", parameterHash: "hash-a" });
    await setUp([
      sampleHotfix("approval", { action, skipStaging: "Event starts in five minutes" }),
    ]);
    state.actions.set("hotfix", action);
    await using _ = await open("hf-1");
    const approve = dialog().getByRole("button", { name: "Approve" });
    await expect.element(approve).toBeDisabled();
    await userEvent.fill(dialog().getByLabelText("Type production to approve"), "production");
    await shot("06-approve");
    await userEvent.click(approve);
    await vi.waitFor(() =>
      expect(state.confirms).toEqual([{ parameterHash: "hash-a", typedEnvironment: "production" }]),
    );
  });

  it("shows a changed action again and drops what was typed", async () => {
    const action = sampleAction({ id: "act-1", parameterHash: "hash-a" });
    await setUp([sampleHotfix("approval", { action })]);
    await using screen = await open("hf-1");
    await userEvent.fill(dialog().getByLabelText("Type production to approve"), "production");
    state.hotfixes = [sampleHotfix("approval", { action: { ...action, parameterHash: "hash-b" } })];
    await screen.rerender(<HotfixWindow hotfixId="hf-1" open onClose={() => undefined} />);
    window.dispatchEvent(new Event("focus"));
    document.dispatchEvent(new Event("visibilitychange"));
    await expect
      .element(dialog().getByText("This changed while you had it open.", { exact: false }), {
        timeout: 8_000,
      })
      .toBeVisible();
    await expect.element(dialog().getByLabelText("Type production to approve")).toHaveValue("");
    await expect.element(dialog().getByRole("button", { name: "Approve" })).toBeDisabled();
    expect(state.confirms).toEqual([]);
  });

  it("waits for a second person after you approve", async () => {
    const action = sampleAction({
      id: "act-1",
      required: 2,
      waitingFor: 1,
      youConfirmed: true,
      proposer: { memberId: "m-other", memberName: "Robin" },
      confirmations: [
        { memberId: SAMPLE_VIEWER_ID, memberName: "You", at: "2026-12-09T10:00:00.000Z" },
      ],
    });
    await setUp([sampleHotfix("approval", { action, risky: true })]);
    await using _ = await open("hf-1");
    await expect.element(dialog().getByText("Waiting for a second person")).toBeVisible();
    await expect.element(dialog().getByText("Asked in their inbox")).toBeVisible();
    await expect.element(dialog().getByRole("button", { name: "Approve" })).not.toBeInTheDocument();
    await shot("07-waiting");
  });

  it("shows progress while it deploys", async () => {
    await setUp([
      sampleHotfix("deploying", {
        steps: [
          { name: "Arena", state: "done" },
          { name: "Forest", state: "running" },
          { name: "Zones, 9 servers", state: "waiting" },
        ],
      }),
    ]);
    await using _ = await open("hf-1");
    await expect.element(dialog().getByText("Deploying the hotfix")).toBeVisible();
    await expect.element(dialog().getByText("Forest")).toBeVisible();
    await shot("08-deploying");
  });

  it("lists the pull requests back and proposes a roll back when it is live", async () => {
    const live = sampleHotfix("live", {
      steps: [{ name: "Arena", state: "done" }],
      back: [
        { ...sampleHotfix("ready").pulls[0]!, number: 47, into: "main", state: "merged" },
        { ...sampleHotfix("ready").pulls[0]!, number: 48, into: "dev", state: "open" },
      ],
    });
    await setUp([live]);
    state.actions.set(
      "rollback",
      sampleAction({
        id: "act-rb",
        kind: "rollback",
        summary: "Roll Alpha back",
        parameterHash: "rb",
      }),
    );
    await using _ = await open("hf-1");
    await expect.element(dialog().getByText("Hotfix is in production")).toBeVisible();
    await expect.element(dialog().getByText("Into main")).toBeVisible();
    await expect.element(dialog().getByText("Into dev")).toBeVisible();
    await shot("09-live");
    await userEvent.click(dialog().getByRole("button", { name: "Roll back" }));
    await expect.element(dialog().getByText("Roll back the hotfix")).toBeVisible();
    await expect.element(dialog().getByText("Roll Alpha back")).toBeVisible();
    expect(state.calls).toEqual(["rollBack hf-1"]);
    await shot("10-rollback");
  });

  it("shows where a failed hotfix stopped, and offers to roll back what went out", async () => {
    await setUp([
      sampleHotfix("failed", {
        onProduction: true,
        attention: "Forest did not come back after the restart.",
        steps: [
          { name: "Arena", state: "done" },
          { name: "Forest", state: "failed", note: "Did not come back" },
        ],
      }),
    ]);
    await using _ = await open("hf-1");
    await expect.element(dialog().getByText("The hotfix stopped")).toBeVisible();
    await expect.element(dialog().getByRole("button", { name: "Roll back" })).toBeVisible();
    await expect
      .element(dialog().getByRole("button", { name: "Cancel hotfix" }))
      .not.toBeInTheDocument();
    await shot("11-failed");
  });

  it("asks twice before it cancels", async () => {
    await setUp([sampleHotfix("ready")]);
    await using _ = await open("hf-1");
    await userEvent.click(dialog().getByRole("button", { name: "Cancel hotfix" }));
    expect(state.calls).toEqual([]);
    await userEvent.click(dialog().getByRole("button", { name: "Yes, cancel it" }));
    await vi.waitFor(() => expect(state.calls).toEqual(["cancel hf-1"]));
  });
});

describe("HotfixButton", () => {
  it("hides without deploy", async () => {
    await setUp();
    usePendingActionsStore.setState({ deployer: false });
    await using screen = await render(<HotfixButton />, { router: "/" });
    await expect.element(screen.getByRole("button", { name: "Hotfix" })).not.toBeInTheDocument();
  });

  it("opens the window", async () => {
    await setUp();
    await using screen = await render(<HotfixButton />, { router: "/" });
    await userEvent.click(screen.getByRole("button", { name: "Hotfix" }));
    await expect.element(dialog().getByText("Start a hotfix")).toBeVisible();
  });
});
