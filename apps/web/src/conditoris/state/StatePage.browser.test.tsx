import type { ConfirmRequest, PendingActionView } from "@conditoris/client/deploy";
import type { CodeitorisStatus } from "@conditoris/client/localApi";
import type { PipelineNetwork } from "@conditoris/client/pipeline";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "../../index.css";
import { render } from "../../../test/render";
import type { DeployApi } from "../deploy/deployApi";
import type { StubDeployApi } from "../deploy/deployStub";
import type { PipelineApi } from "./pipelineApi";

const state = vi.hoisted(() => ({
  deploy: null as DeployApi | null,
  pipeline: null as PipelineApi | null,
  requests: [] as ConfirmRequest[],
  chats: [] as Array<{ message: string; networks: ReadonlyArray<string> }>,
}));

vi.mock(import("~/components/ui/sidebar"), async (original) => ({
  ...(await original()),
  SidebarInset: (({ children }: { children: ReactNode }) => <main>{children}</main>) as never,
}));
vi.mock(import("../deploy/pendingActionsStore"), async (original) => ({
  ...(await original()),
  usePendingActionsPolling: () => undefined,
}));
vi.mock(import("./useDeployChat"), async (original) => ({
  ...(await original()),
  useDeployChat: () => async (message: string, networks: ReadonlyArray<string>) => {
    state.chats.push({ message, networks });
    return null;
  },
}));
vi.mock(import("./pipelineApi"), async (original) => {
  const forward =
    <K extends keyof PipelineApi>(key: K) =>
    (...args: never[]) =>
      (state.pipeline![key] as (...a: never[]) => unknown)(...args);
  return {
    ...(await original()),
    pipelineApi: {
      pipeline: forward("pipeline"),
      plan: forward("plan"),
      start: forward("start"),
      move: forward("move"),
      pause: forward("pause"),
      resume: forward("resume"),
    } as PipelineApi,
  };
});
vi.mock(import("../deploy/deployApi"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    deployApi: new Proxy({} as DeployApi, {
      get:
        (_target, key: keyof DeployApi) =>
        (...args: never[]) => {
          if (key === "confirm") state.requests.push(args[1] as unknown as ConfirmRequest);
          return (state.deploy![key] as (...a: never[]) => unknown)(...args);
        },
    }),
  };
});

import { useCodeitorisStatusStore } from "../codeitorisStatusStore";
import { createStubDeployApi, sam, SAMPLE_VIEWER_ID } from "../deploy/deployStub";
import { usePendingActionsStore } from "../deploy/pendingActionsStore";
import { createStubPipelineApi } from "./pipelineStub";
import { StatePage } from "./StatePage";

const NO_DEPLOY: ReadonlyArray<PipelineNetwork> = [
  { slug: "north", displayName: "North", canDeploy: false },
  { slug: "south", displayName: "South", canDeploy: false },
];

function setUp({
  viewer = SAMPLE_VIEWER_ID,
  networks,
  deployer = true,
  alter,
}: {
  readonly viewer?: string;
  readonly networks?: ReadonlyArray<PipelineNetwork>;
  readonly deployer?: boolean;
  /** Changes each action a move proposes, as the backend might between plan and start. */
  readonly alter?: (action: PendingActionView) => PendingActionView;
} = {}) {
  const stub = createStubDeployApi();
  const deploy: StubDeployApi =
    alter === undefined ? stub : { ...stub, insert: (action) => stub.insert(alter(action)) };
  state.deploy = deploy;
  state.pipeline = createStubPipelineApi(deploy, {
    stepMs: 30,
    secondAfterMs: null,
    ...(networks === undefined ? {} : { networks }),
  });
  state.requests = [];
  state.chats = [];
  useCodeitorisStatusStore.setState({
    status: {
      backendUrl: "https://backend.example.com",
      account: { state: "signed-in", session: { member: { id: viewer } } },
      reachability: { reachable: true, checkedAt: "2026-01-01T00:00:00.000Z" },
      signIn: { phase: "idle" },
    } as unknown as CodeitorisStatus,
    loadError: null,
  });
  usePendingActionsStore.setState({ deployer, deployerCheckedAt: 0 });
  return deploy;
}

const open = (path = "/state") => render(<StatePage />, { router: path });

const table = (name: string) => page.getByRole("table", { name });
const panel = () => page.getByRole("region", { name: "Deploy agent" });
const dialog = () => page.getByRole("dialog");

const rowTitles = (name: string) =>
  [...table(name).element().querySelectorAll("tbody [role=row]")].map(
    (row) => row.querySelector("[role=cell] label, [role=cell] span.font-medium")?.textContent,
  );

const pick = (title: string) => userEvent.click(page.getByRole("checkbox", { name: title }));

async function typeProduction() {
  await userEvent.click(dialog().getByRole("textbox", { name: "Type production to confirm" }));
  await userEvent.keyboard("production{Enter}");
}

/** Takes Commons to staging on both networks, so production has a two-person move to offer. */
async function promoteCommons() {
  await pick("Seasonal reward calendars");
  await userEvent.click(panel().getByRole("button", { name: "Promote to staging" }));
  await userEvent.click(dialog().getByRole("button", { name: "Promote to staging" }));
  await expect
    .element(dialog().getByRole("heading", { name: "Commons is on staging" }))
    .toBeVisible();
}

describe("the State page", () => {
  it("sorts each table by any column and says so", async () => {
    setUp();
    await using _screen = await open();
    const header = table("Ready for testing").getByRole("columnheader", { name: "Change" });
    await expect.element(header).toHaveAttribute("aria-sort", "none");
    await userEvent.click(header.getByRole("button"));
    await expect.element(header).toHaveAttribute("aria-sort", "ascending");
    const ascending = rowTitles("Ready for testing");
    expect(ascending).toEqual(ascending.toSorted((a, b) => a!.localeCompare(b!)));
    await userEvent.click(header.getByRole("button"));
    await expect.element(header).toHaveAttribute("aria-sort", "descending");
    expect(rowTitles("Ready for testing")).toEqual(ascending.toReversed());
    await expect
      .element(table("Staging").getByRole("columnheader", { name: "Change" }))
      .toHaveAttribute("aria-sort", "none");
  });

  it("checks the whole bundle when one of its changes is checked", async () => {
    setUp();
    await using _screen = await open();
    await pick("Teleport errors name the server");
    for (const title of ["Cooldowns carry over between servers", "Feature flags per group"]) {
      await expect.element(page.getByRole("checkbox", { name: title })).toBeChecked();
    }
    await expect
      .element(page.getByRole("checkbox", { name: "Proxies move players off before a restart" }))
      .not.toBeChecked();
    const going = panel().getByRole("region", { name: "Going to staging" });
    await expect.element(going.getByText("Commons")).toBeVisible();
    await expect.element(going.getByText("6 changes")).toBeVisible();
  });

  it("promotes to staging with one click and shows each step", async () => {
    setUp();
    await using _screen = await open();
    await pick("Seasonal reward calendars");
    await userEvent.click(panel().getByRole("button", { name: "Promote to staging" }));
    await expect.element(dialog().getByText("What happens on North")).toBeVisible();
    await expect.element(dialog().getByRole("checkbox", { name: "South" })).toBeChecked();
    await userEvent.click(dialog().getByRole("button", { name: "Promote to staging" }));
    await expect
      .element(dialog().getByRole("heading", { name: "Commons is on staging" }))
      .toBeVisible();
    expect(state.requests.map((request) => request.parameterHash)).toEqual([
      "hash-act-move-1",
      "hash-act-move-2",
    ]);
    await expect
      .element(dialog().getByRole("list", { name: "Steps on North" }).getByText("Done").first())
      .toBeVisible();
    await expect
      .element(dialog().getByRole("button", { name: "Deploy to production" }))
      .toBeVisible();
    await userEvent.click(dialog().getByText("Close", { exact: true }));
    await expect.element(table("Staging").getByText("Seasonal reward calendars")).toBeVisible();
  });

  it("deploys to production for one person once production is typed", async () => {
    setUp();
    await using _screen = await open();
    await pick("Claim borders show on the map");
    await userEvent.click(panel().getByRole("button", { name: "Deploy to production" }));
    await expect.element(dialog().getByText("Restart order")).toBeVisible();
    await expect.element(dialog().getByRole("radio", { name: /Now/ })).toBeChecked();
    await expect.element(dialog().getByText("Suggested")).toBeVisible();
    const deploy = dialog().getByRole("button", { name: "Deploy now" });
    await expect.element(deploy).toBeDisabled();
    await typeProduction();
    await expect
      .element(dialog().getByRole("heading", { name: "Claims is in production" }))
      .toBeVisible();
    expect(state.requests).toEqual([
      { parameterHash: "hash-act-move-1", typedEnvironment: "production" },
    ]);
    await expect.element(dialog().getByRole("button", { name: "Copy for Discord" })).toBeVisible();
    await userEvent.click(dialog().getByRole("button", { name: "Roll back" }));
    await expect.element(dialog().getByRole("textbox", { name: "Why" })).toBeVisible();
  });

  it("asks a second person when two have to approve, and shows who", async () => {
    setUp();
    await using _screen = await open();
    await promoteCommons();
    await userEvent.click(dialog().getByRole("button", { name: "Deploy to production" }));
    await expect.element(dialog().getByText(/Two people have to approve this/)).toBeVisible();
    await expect.element(dialog().getByRole("button", { name: "Approve" })).toBeVisible();
    await typeProduction();
    await expect
      .element(dialog().getByRole("heading", { name: "Waiting for a second person" }))
      .toBeVisible();
    const approvals = dialog().getByRole("list", { name: "Approvals" }).first();
    await expect.element(approvals.getByText("You")).toBeVisible();
    await expect.element(approvals.getByText("Approved")).toBeVisible();
    await expect.element(approvals.getByText("Sam or Kim")).toBeVisible();
    await expect.element(approvals.getByText("Asked in their inbox")).toBeVisible();
    await userEvent.click(dialog().getByText("Close", { exact: true }));
    await expect.element(panel().getByText("Waiting for a second person").first()).toBeVisible();
  });

  it("lets the second person approve from the page, and shows a changed action again", async () => {
    const deploy = setUp({
      viewer: sam.memberId,
      alter: (action) => ({ ...action, proposer: { memberId: "m-kim", memberName: "Kim" } }),
    });
    await state.pipeline!.start({
      to: "production",
      bundles: ["acme/claims"],
      networks: ["north"],
    });
    await using _screen = await open("/state?move=move-1");
    await expect
      .element(dialog().getByText(/asked for this\. It starts once approved/))
      .toBeVisible();
    await expect.element(dialog().getByRole("button", { name: "Approve" })).toBeVisible();
    deploy.change("act-move-1", { parameterHash: "hash-new" });
    await expect
      .element(dialog().getByRole("button", { name: "Show it again" }), { timeout: 8_000 })
      .toBeVisible();
    await expect.element(dialog().getByRole("button", { name: "Approve" })).toBeDisabled();
    await userEvent.click(dialog().getByRole("button", { name: "Show it again" }));
    await typeProduction();
    await expect
      .element(dialog().getByRole("heading", { name: "Claims is in production" }))
      .toBeVisible();
    expect(state.requests).toEqual([{ parameterHash: "hash-new", typedEnvironment: "production" }]);
  });

  it("never approves a move that differs from its plan", async () => {
    setUp({ alter: (action) => ({ ...action, warnings: ["The build changed."] }) });
    await using _screen = await open();
    await pick("Claim borders show on the map");
    await userEvent.click(panel().getByRole("button", { name: "Deploy to production" }));
    await expect.element(dialog().getByText("Restart order")).toBeVisible();
    await typeProduction();
    await expect.element(dialog().getByText(/nothing is approved yet/)).toBeVisible();
    await expect.element(dialog().getByRole("button", { name: "Approve" })).toBeVisible();
    expect(state.requests).toEqual([]);
  });

  it("opens the agent's chat with the message", async () => {
    setUp();
    await using _screen = await open();
    await userEvent.click(panel().getByRole("textbox", { name: "Message the deploy agent" }));
    await userEvent.keyboard("What is on staging?{Enter}");
    expect(state.chats).toEqual([{ message: "What is on staging?", networks: ["north", "south"] }]);
  });

  it("shows the tables without anything to act on for a member without deploy", async () => {
    setUp({ networks: NO_DEPLOY, deployer: false });
    await using _screen = await open();
    await expect.element(table("Ready for testing")).toBeVisible();
    await expect.element(page.getByText("Seasonal reward calendars")).toBeVisible();
    expect(page.getByRole("checkbox").elements()).toHaveLength(0);
    await expect.element(panel()).not.toBeInTheDocument();
    await expect
      .element(page.getByRole("button", { name: /Promote|Deploy|Hotfix/ }))
      .not.toBeInTheDocument();
  });

  it("says the changes are unknown while the backend reads no pull requests", async () => {
    setUp();
    const pipeline = state.pipeline!;
    state.pipeline = {
      ...pipeline,
      pipeline: async () => ({ ...(await pipeline.pipeline()), pullRequestsConnected: false }),
    };
    await using _screen = await open();
    await expect.element(page.getByText("Changes unknown")).toBeVisible();
    await expect.element(page.getByText("Nothing here.")).not.toBeInTheDocument();
  });

  it("fits a narrow window without scrolling sideways", async () => {
    await page.viewport(600, 900);
    setUp();
    await using _screen = await open();
    await expect.element(table("Production")).toBeVisible();
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
    const header = table("Staging").getByRole("columnheader", { name: "Made by" });
    await userEvent.click(header.getByRole("button"));
    await expect.element(header).toHaveAttribute("aria-sort", "ascending");
    await pick("Seasonal reward calendars");
    await expect.element(panel().getByRole("button", { name: "Promote to staging" })).toBeVisible();
    await page.viewport(1440, 900);
  });
});
