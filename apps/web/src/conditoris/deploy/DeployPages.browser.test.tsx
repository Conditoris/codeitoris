import type { ConfirmRequest } from "@conditoris/client/deploy";
import type { CodeitorisStatus } from "@conditoris/client/localApi";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "../../index.css";
import { render } from "../../../test/render";
import type { DeployApi } from "./deployApi";

const state = vi.hoisted(() => ({
  api: null as DeployApi | null,
  requests: [] as ConfirmRequest[],
  schedules: [] as string[],
  capability: "deploy" as "view" | "deploy",
  accessLoads: 0,
}));

vi.mock(import("~/components/ui/sidebar"), async (original) => ({
  ...(await original()),
  SidebarInset: (({ children }: { children: ReactNode }) => <main>{children}</main>) as never,
}));
// The header's poller rechecks the deployer on window focus, which would hide what a 403 does.
vi.mock(import("./pendingActionsStore"), async (original) => ({
  ...(await original()),
  usePendingActionsPolling: () => undefined,
}));
vi.mock(import("../memberAccess"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    loadMemberAccess: async () => {
      state.accessLoads++;
      const networks = [
        { slug: "north", displayName: "North", capability: state.capability },
        { slug: "south", displayName: "South", capability: "view" as const },
      ];
      return { access: actual.memberAccess(networks, []), networks, projects: [] };
    },
  };
});
vi.mock(import("../state/stateApi"), async (original) => ({
  ...(await original()),
  stateApi: {
    view: async (project: string) => ({
      project,
      displayName: "North",
      builtAt: "2026-12-09T10:00:00Z",
      listening: false,
      gamemodesRunning: 0,
      gamemodes: 0,
      serversReporting: 0,
      servers: 0,
      production: [],
      staging: [],
      problems: [],
      recent: [],
      pullRequestsConnected: false,
      merged: [],
      waitingInDev: [],
      ticketsConnected: false,
      upcoming: [],
      brief: { text: "", tokens: 0, budget: 0, builtAt: "2026-12-09T10:00:00Z" },
    }),
  },
}));
vi.mock(import("./deployApi"), async (original) => {
  const actual = await original();
  const forward = <K extends keyof DeployApi>(key: K) =>
    ((...args: never[]) =>
      (state.api![key] as (...a: never[]) => unknown)(...args)) as DeployApi[K];
  return {
    ...actual,
    deployApi: {
      actions: forward("actions"),
      action: forward("action"),
      confirm: (id: string, request: ConfirmRequest) => {
        state.requests.push(request);
        return state.api!.confirm(id, request);
      },
      schedule: (id: string, startAt: string) => {
        state.schedules.push(startAt);
        return state.api!.schedule(id, startAt);
      },
      watch: forward("watch"),
      proposeRollback: forward("proposeRollback"),
      releaseState: forward("releaseState"),
      overview: forward("overview"),
      releases: forward("releases"),
      promotion: forward("promotion"),
      signal: forward("signal"),
      reclassify: forward("reclassify"),
      acceptClassification: forward("acceptClassification"),
      releaseContent: forward("releaseContent"),
      changelog: forward("changelog"),
      draftChangelog: forward("draftChangelog"),
      saveChangelog: forward("saveChangelog"),
    },
  };
});

import { CodeitorisApiError } from "../codeitorisApi";
import { useCodeitorisStatusStore } from "../codeitorisStatusStore";
import { usePendingActionsStore } from "./pendingActionsStore";
import { ChangelogPage } from "./ChangelogPage";
import { ConfirmPage } from "./ConfirmPage";
import { DetailsPage } from "../state/DetailsPage";
import { ReleaseChecks } from "./ReleaseChecks";
import { createStubDeployApi, HOSTILE_READING, SAMPLE_VIEWER_ID } from "./deployStub";

function signIn({ viewer = SAMPLE_VIEWER_ID as string | null, reachable = true } = {}) {
  useCodeitorisStatusStore.setState({
    status: {
      backendUrl: "https://backend.example.com",
      account: {
        state: "signed-in",
        session: viewer === null ? null : { member: { id: viewer } },
      },
      reachability: { reachable, checkedAt: "2026-01-01T00:00:00.000Z" },
      signIn: { phase: "idle" },
    } as unknown as CodeitorisStatus,
    loadError: null,
  });
}

function setUp(capability: "view" | "deploy" = "deploy") {
  state.api = createStubDeployApi();
  state.requests = [];
  state.schedules = [];
  state.capability = capability;
  state.accessLoads = 0;
  signIn();
  usePendingActionsStore.setState({ deployer: capability === "deploy", deployerCheckedAt: 0 });
}

const confirm = (id: string) => {
  setUp();
  return render(<ConfirmPage actionId={id} />, { router: "/deploy" });
};
const details = (capability: "view" | "deploy" = "deploy") => {
  setUp(capability);
  return render(<DetailsPage />, { router: "/state/details" });
};
const typeProduction = async () => {
  await userEvent.click(page.getByRole("textbox", { name: "Type production to confirm" }));
  await userEvent.keyboard("production{Enter}");
};

describe("the confirm screen", () => {
  it("shows the classifier's reading as plain text, never as links or formatting", async () => {
    await using screen = await confirm("act-deploy");
    const reading = page.getByTestId("agent-reading");
    await expect.element(reading).toBeVisible();
    const box = reading.element();
    expect(box.textContent).toContain(HOSTILE_READING);
    expect(box.querySelectorAll("a, img, strong, em, b, i, code")).toHaveLength(0);
    expect(screen.container.querySelectorAll('a[href^="https://example.com"]')).toHaveLength(0);
  });

  it("names the rule and the file that forced two confirmers", async () => {
    await using _screen = await confirm("act-deploy");
    await expect.element(page.getByRole("heading", { name: "Needs two confirmers" })).toBeVisible();
    const rules = page.getByRole("list", { name: "Rules that fired" });
    await expect
      .element(rules.getByText("A changed file matches a schema or migration path"))
      .toBeVisible();
    await expect
      .element(rules.getByText("acme/shop-plugin:src/main/resources/db/V12__refunds.sql"))
      .toBeVisible();
  });

  it("confirms a production deploy from the keyboard, typing the environment name", async () => {
    await using _screen = await confirm("act-deploy");
    await expect.element(page.getByText("Type production to confirm.")).toBeVisible();
    await typeProduction();
    await expect.element(page.getByText(/You confirmed first/)).toBeVisible();
    await expect.element(page.getByText(/for a second person with deploy on north/)).toBeVisible();
    expect(state.requests).toEqual([{ parameterHash: "c41f09e2", typedEnvironment: "production" }]);
    await expect.element(page.getByRole("form", { name: "Confirm" })).not.toBeInTheDocument();
    await expect.element(page.getByText(/You confirmed this already/)).toBeVisible();
  });

  it("shows the backend's warnings and schedules before confirming the new hash", async () => {
    await using _screen = await confirm("act-deploy");
    await expect
      .element(page.getByText("112 players are online, above the threshold of 80."))
      .toBeVisible();
    await userEvent.click(page.getByRole("radio", { name: "Start now" }));
    await userEvent.keyboard("{ArrowDown}");
    const at = page.getByLabelText("Start at");
    await expect.element(at).toBeVisible();
    await userEvent.fill(at, "2031-01-02T04:00");
    await typeProduction();
    await expect.element(page.getByText(/You confirmed first/)).toBeVisible();
    expect(state.schedules).toEqual([new Date("2031-01-02T04:00").toISOString()]);
    expect(state.requests[0]?.parameterHash).toBe("c41f09e2-s");
  });

  it("asks for a second confirmer in the same request", async () => {
    await using _screen = await confirm("act-promotion");
    await userEvent.click(page.getByRole("checkbox", { name: "Ask for a second confirmer too" }));
    await page.getByRole("button", { name: "Confirm", exact: true }).click();
    await expect.element(page.getByText(/You confirmed first/)).toBeVisible();
    expect(state.requests).toEqual([{ parameterHash: "hash-act-promotion", askForSecond: true }]);
  });

  it("shows who confirmed first and the time left", async () => {
    await using _screen = await confirm("act-hotpatch");
    await expect.element(page.getByText(/Sam confirmed first/)).toBeVisible();
    await expect.element(page.getByText(/2\d minutes left for a second person/)).toBeVisible();
    await expect
      .element(page.getByRole("button", { name: "Give the second confirmation" }))
      .toBeVisible();
  });

  it("tells the proposer of a two-confirmer action why they can't confirm", async () => {
    await using _screen = await confirm("act-own");
    await expect
      .element(page.getByText(/Your agent proposed this, and it needs two/))
      .toBeVisible();
    await expect.element(page.getByRole("form", { name: "Confirm" })).not.toBeInTheDocument();
  });

  it("hides the form while it is still checking who the viewer is", async () => {
    setUp();
    signIn({ viewer: null });
    await using _screen = await render(<ConfirmPage actionId="act-promotion" />, {
      router: "/deploy",
    });
    await expect.element(page.getByText("Checking access.")).toBeVisible();
    await expect.element(page.getByRole("form", { name: "Confirm" })).not.toBeInTheDocument();
  });

  it("hides the form while it is still checking whether the viewer holds deploy", async () => {
    setUp();
    usePendingActionsStore.setState({ deployer: null });
    await using _screen = await render(<ConfirmPage actionId="act-promotion" />, {
      router: "/deploy",
    });
    await expect.element(page.getByText("Checking access.")).toBeVisible();
    await expect.element(page.getByRole("form", { name: "Confirm" })).not.toBeInTheDocument();
  });

  it("tells a member without deploy on the network why there is no form", async () => {
    setUp();
    const stub = state.api!;
    state.api = {
      ...stub,
      action: async (id) => ({ ...(await stub.action(id)), viewerCanDeploy: false }),
    };
    await using _screen = await render(<ConfirmPage actionId="act-promotion" />, {
      router: "/deploy",
    });
    await expect.element(page.getByText("You need deploy on this network.")).toBeVisible();
    await expect.element(page.getByRole("form", { name: "Confirm" })).not.toBeInTheDocument();
  });

  it("tells a member who lost deploy why there is no form", async () => {
    setUp();
    usePendingActionsStore.setState({ deployer: false });
    await using _screen = await render(<ConfirmPage actionId="act-promotion" />, {
      router: "/deploy",
    });
    await expect.element(page.getByText("You need deploy on this network.")).toBeVisible();
    await expect.element(page.getByRole("form", { name: "Confirm" })).not.toBeInTheDocument();
  });

  it("shows a 409's message and reloads the action as it stands now", async () => {
    setUp();
    const stub = state.api!;
    let expired = false;
    state.api = {
      ...stub,
      action: async (id) => {
        const found = await stub.action(id);
        return expired ? { ...found, state: "expired" } : found;
      },
      confirm: async () => {
        expired = true;
        throw new CodeitorisApiError({
          status: 409,
          code: "action.expired",
          detail: "This action expired. Ask the agent to propose it again.",
        });
      },
    };
    await using _screen = await render(<ConfirmPage actionId="act-hotpatch" />, {
      router: "/deploy",
    });
    await typeProduction();
    await expect
      .element(page.getByText("This action expired. Ask the agent to propose it again."))
      .toBeVisible();
    await expect.element(page.getByText(/This action expired .* before enough/)).toBeVisible();
    await expect.element(page.getByRole("form", { name: "Confirm" })).not.toBeInTheDocument();
  });

  it("asks again whether the member can deploy when a confirm is refused with 403", async () => {
    setUp();
    const recheck = vi.fn(async () => undefined);
    usePendingActionsStore.setState({ recheckDeployer: recheck });
    state.api = {
      ...state.api!,
      confirm: async () => {
        throw new CodeitorisApiError({ status: 403, code: null, detail: "You need deploy." });
      },
    };
    await using _screen = await render(<ConfirmPage actionId="act-deploy" />, {
      router: "/deploy",
    });
    await typeProduction();
    await expect.element(page.getByText("You need deploy.")).toBeVisible();
    expect(recheck).toHaveBeenCalledOnce();
  });

  it("keeps showing the action as it was when the backend can't be reached", async () => {
    setUp();
    const stub = state.api!;
    let offline = false;
    const unreachable = () =>
      new CodeitorisApiError({
        status: 0,
        code: null,
        detail: "Codeitoris could not reach this environment's server.",
      });
    state.api = {
      ...stub,
      action: async (id) => {
        if (offline) throw unreachable();
        return stub.action(id);
      },
      confirm: async () => {
        offline = true;
        signIn({ reachable: false });
        throw unreachable();
      },
    };
    await using _screen = await render(<ConfirmPage actionId="act-deploy" />, {
      router: "/deploy",
    });
    await typeProduction();
    await expect.element(page.getByText(/as it was when the backend last answered/)).toBeVisible();
    await expect
      .element(page.getByRole("heading", { name: "Deploy 2026.12.09-1 to production" }))
      .toBeVisible();
  });

  it("says an expired action expired and offers no confirmation", async () => {
    await using _screen = await confirm("act-expired");
    await expect.element(page.getByText(/This action expired/)).toBeVisible();
    await expect.element(page.getByText(/Ask the agent to propose it again/)).toBeVisible();
    await expect.element(page.getByRole("form", { name: "Confirm" })).not.toBeInTheDocument();
  });

  it("says why a scheduled deploy didn't start, in the backend's words", async () => {
    await using _screen = await confirm("act-stopped");
    await expect.element(page.getByText(/131 players were online at the start time/)).toBeVisible();
  });

  it("starts a scheduled action once someone says they're watching", async () => {
    await using _screen = await confirm("act-watching");
    await page.getByRole("button", { name: "I'm watching, start it" }).click();
    await expect.element(page.getByText(/Started. Sample data/)).toBeVisible();
  });

  it("offers the watch button only to a known deployer", async () => {
    setUp();
    usePendingActionsStore.setState({ deployer: null });
    await using _screen = await render(<ConfirmPage actionId="act-watching" />, {
      router: "/deploy",
    });
    await expect.element(page.getByText("Checking access.")).toBeVisible();
    await expect
      .element(page.getByRole("button", { name: "I'm watching, start it" }))
      .not.toBeInTheDocument();
  });

  it("tells a member without deploy on the network why they can't start it", async () => {
    setUp();
    const stub = state.api!;
    state.api = {
      ...stub,
      action: async (id) => ({ ...(await stub.action(id)), viewerCanDeploy: false }),
    };
    await using _screen = await render(<ConfirmPage actionId="act-watching" />, {
      router: "/deploy",
    });
    await expect.element(page.getByText("You need deploy on this network.")).toBeVisible();
    await expect
      .element(page.getByRole("button", { name: "I'm watching, start it" }))
      .not.toBeInTheDocument();
  });

  it("shows an error and asks the backend nothing for a link with no action", async () => {
    setUp();
    const action = vi.fn(state.api!.action);
    state.api = { ...state.api!, action };
    await using _screen = await render(<ConfirmPage actionId="" />, { router: "/deploy" });
    await expect.element(page.getByText(/The link names no action/)).toBeVisible();
    expect(action).not.toHaveBeenCalled();
  });

  it("shows a dashboard proposal's frozen settings without asking to type", async () => {
    await using _screen = await confirm("act-dashboard");
    await expect.element(page.getByText("server.max-players")).toBeVisible();
    await expect.element(page.getByText("150", { exact: true })).toBeVisible();
    await expect
      .element(page.getByRole("textbox", { name: "Type production to confirm" }))
      .not.toBeInTheDocument();
  });
});

describe("the Details page", () => {
  it("shows a split rollout with the backend's safe next step", async () => {
    await using _screen = await details();
    const servers = page.getByRole("list", { name: "Servers in ro-318" });
    await expect.element(servers.getByText(": survival-01, survival-02")).toBeVisible();
    await expect.element(page.getByText(/Roll back production gamemode:survival/)).toBeVisible();
    await expect.element(page.getByText(/did not report the new digest/)).toBeVisible();
  });

  it("shows slots, notes, schedules, incidents and rollbacks from the release state", async () => {
    await using _screen = await details();
    const slots = page.getByRole("list", { name: "Environments" });
    await expect.element(slots.getByText("gamemode:survival")).toBeVisible();
    await expect
      .element(slots.getByRole("link", { name: "Changelog" }).first())
      .toHaveAttribute("href", "/deploy/changelog/rel-1202?network=north");
    await expect.element(page.getByText(/^Staging runs 2026.12.09-1/)).toBeVisible();
    await expect
      .element(page.getByRole("region", { name: "Scheduled deploys" }).getByText(/^Deploy 2026/))
      .toBeVisible();
    await expect.element(page.getByText(/Shop refunds went missing/)).toBeVisible();
    await expect
      .element(page.getByText("Crates gave double rewards after the restart."))
      .toBeVisible();
  });

  it("shows players, the deploy limits, quiet servers and each release's requirement", async () => {
    await using _screen = await details();
    await expect
      .element(
        page.getByText(
          "112 players online. Production deploys are warned above 80 players and 18:00 to 22:00 Europe/London.",
        ),
      )
      .toBeVisible();
    const heartbeats = page.getByRole("list", { name: "Server heartbeats" });
    await expect.element(heartbeats.getByText("3 servers reporting")).toBeVisible();
    await expect
      .element(heartbeats.getByText(/^5 servers reporting, 1 quiet, last heard/))
      .toBeVisible();
    const releases = page.getByRole("list", { name: "Releases" });
    await expect.element(releases.getByText("Smoke test passed").first()).toBeVisible();
    await expect.element(releases.getByText(/Production needs two confirmers\./)).toBeVisible();
    await expect
      .element(releases.getByRole("link", { name: "Details" }).first())
      .toHaveAttribute("href", "/deploy/changelog/rel-1209?network=north");
  });

  it("says why player counts are missing and still lists the releases", async () => {
    setUp();
    state.api = { ...state.api!, overview: () => Promise.reject(new Error("Backend down.")) };
    await using _screen = await render(<DetailsPage />, { router: "/state/details" });
    await expect.element(page.getByText("Backend down.")).toBeVisible();
    await expect.element(page.getByRole("list", { name: "Releases" })).toBeVisible();
  });

  it("leaves out the release records for a member without deploy", async () => {
    await using _screen = await details("view");
    await expect.element(page.getByRole("region", { name: "Next up" })).toBeVisible();
    await expect.element(page.getByRole("list", { name: "Releases" })).not.toBeInTheDocument();
  });
});

const changelog = (path = "/deploy") =>
  render(<ChangelogPage network="north" releaseId="rel-1209" />, { router: path });
const releasePage = () => changelog();

describe("the changelog screen", () => {
  it("adds a left-out PR, saves the edit and offers a copy", async () => {
    setUp();
    await using _screen = await changelog();
    const text = page.getByRole("textbox", { name: "Discord text" });
    await expect.element(text).toHaveValue(expect.stringContaining("**General Changes**"));
    await page.getByRole("button", { name: "Add a line" }).first().click();
    await expect.element(text).toHaveValue(expect.stringContaining("> - Bump the Gradle wrapper"));
    await page.getByRole("button", { name: "Save" }).click();
    await expect.element(page.getByText("Edited by You", { exact: false })).toBeVisible();
    await expect.element(page.getByRole("button", { name: "Copy for Discord" })).toBeVisible();
  });

  it("copies the saved text and holds Back while edits are unsaved", async () => {
    setUp();
    await using _screen = await changelog("/deploy/changelog/rel-1209?network=north");
    const text = page.getByRole("textbox", { name: "Discord text" });
    await userEvent.fill(text, "Edited but not saved");
    await expect.element(page.getByText(/Copy gives the saved text/)).toBeVisible();
    await page.getByRole("link", { name: "Back to Details" }).click();
    await expect.element(page.getByText("Your edits aren't saved. Leave anyway?")).toBeVisible();
    await page.getByRole("button", { name: "Stay" }).click();
    await expect.element(text).toHaveValue("Edited but not saved");
  });

  it("shows an error and asks the backend nothing when the link has no network", async () => {
    setUp();
    const releaseContent = vi.fn(state.api!.releaseContent);
    const changelogRead = vi.fn(state.api!.changelog);
    state.api = { ...state.api!, releaseContent, changelog: changelogRead };
    await using _screen = await render(<ChangelogPage network="" releaseId="rel-1209" />, {
      router: "/deploy",
    });
    await expect.element(page.getByText("No network in the link")).toBeVisible();
    expect(releaseContent).not.toHaveBeenCalled();
    expect(changelogRead).not.toHaveBeenCalled();
  });

  it("says there is no draft yet, and lets a deployer draft one by release id", async () => {
    setUp();
    const stub = state.api!;
    let drafted = false;
    const draftChangelog = vi.fn(async (releaseId: string) => {
      drafted = true;
      return stub.draftChangelog(releaseId);
    });
    state.api = {
      ...stub,
      changelog: (releaseId) =>
        drafted
          ? stub.changelog(releaseId)
          : Promise.reject(new CodeitorisApiError({ status: 404, code: null, detail: "None." })),
      draftChangelog,
    };
    await using _screen = await changelog();
    await expect.element(page.getByText("No changelog yet")).toBeVisible();
    await expect
      .element(page.getByRole("textbox", { name: "Discord text" }))
      .not.toBeInTheDocument();
    await page.getByRole("button", { name: "Draft the changelog" }).click();
    await expect.element(page.getByRole("textbox", { name: "Discord text" })).toBeVisible();
    await expect
      .element(page.getByRole("heading", { name: "Changelog for 2026.12.09-1" }))
      .toBeVisible();
    expect(draftChangelog).toHaveBeenCalledWith("rel-1209");
  });

  it("offers no draft button to a member without deploy", async () => {
    setUp("view");
    state.api = {
      ...state.api!,
      changelog: () =>
        Promise.reject(new CodeitorisApiError({ status: 404, code: null, detail: "None." })),
    };
    await using _screen = await changelog();
    await expect.element(page.getByText("No changelog yet")).toBeVisible();
    await expect
      .element(page.getByRole("button", { name: "Draft the changelog" }))
      .not.toBeInTheDocument();
  });

  it("saves the edit by release id", async () => {
    setUp();
    const saveChangelog = vi.fn(state.api!.saveChangelog);
    state.api = { ...state.api!, saveChangelog };
    await using _screen = await changelog();
    await userEvent.fill(page.getByRole("textbox", { name: "Discord text" }), "Short note");
    await page.getByRole("button", { name: "Save" }).click();
    await expect.element(page.getByText("Edited by You", { exact: false })).toBeVisible();
    expect(saveChangelog).toHaveBeenCalledWith("rel-1209", "Short note");
  });
});

describe("the release checks", () => {
  it("offers a deployer a fresh classification and applies it only once accepted", async () => {
    setUp();
    await using _screen = await releasePage();
    const section = page.getByRole("region", { name: "Classification" });
    await expect
      .element(section.getByText("Bigger change, two confirmers for production."))
      .toBeVisible();
    await section.getByRole("button", { name: "Classify again" }).click();
    const proposed = page.getByRole("group", { name: "Proposed revision" });
    await expect.element(proposed.getByText("Proposed revision, accept?")).toBeVisible();
    await expect
      .element(section.getByText("Bigger change, two confirmers for production."))
      .toBeVisible();
    await proposed.getByRole("button", { name: "Accept" }).click();
    await expect
      .element(section.getByText("Small change, one confirmer for production."))
      .toBeVisible();
    await expect.element(proposed).not.toBeInTheDocument();
  });

  it("shows no revision and no classify button to a member without deploy", async () => {
    setUp("view");
    await state.api!.reclassify("rel-1209");
    await using _screen = await releasePage();
    const section = page.getByRole("region", { name: "Classification" });
    await expect
      .element(section.getByText("Bigger change, two confirmers for production."))
      .toBeVisible();
    await expect.element(page.getByText("Proposed revision, accept?")).not.toBeInTheDocument();
    await expect
      .element(section.getByRole("button", { name: "Classify again" }))
      .not.toBeInTheDocument();
  });

  it("shows the server's message when a fresh classification is refused", async () => {
    setUp();
    state.api = {
      ...state.api!,
      reclassify: () =>
        Promise.reject(
          new CodeitorisApiError({
            status: 429,
            code: null,
            detail: "Release rel-1209 was classified again less than 10 minutes ago.",
          }),
        ),
    };
    await using _screen = await releasePage();
    await page.getByRole("button", { name: "Classify again" }).click();
    await expect
      .element(page.getByText(/classified again less than 10 minutes ago/))
      .toHaveAttribute("role", "alert");
  });

  it("shows Sentry's lines as text and links only to the backend's Sentry origin", async () => {
    setUp();
    await using screen = await releasePage();
    const signal = page.getByRole("region", { name: "Errors since it went out" });
    await expect.element(signal.getByText("New errors")).toBeVisible();
    await expect
      .element(signal.getByText("NullPointerException in ShopMenu.open, 14 events"))
      .toBeVisible();
    await expect.element(signal.getByRole("button", { name: "Open Sentry" })).toBeVisible();
    await expect.element(signal.getByText("Not on production yet.")).toBeVisible();
    expect(screen.container.querySelectorAll("a[href*='sentry']")).toHaveLength(0);
  });

  it("offers no Sentry link when the backend's Sentry URL is not a bare https origin", async () => {
    setUp();
    const stub = state.api!;
    state.api = {
      ...stub,
      signal: async (id, environment) => ({
        ...(await stub.signal(id, "staging")),
        environment,
        sentryUrl: "https://sentry.example.com/organizations/x/",
      }),
    };
    await using _screen = await releasePage();
    await expect.element(page.getByText("New errors").first()).toBeVisible();
    await expect.element(page.getByRole("button", { name: "Open Sentry" })).not.toBeInTheDocument();
  });

  it("lists the promotion's pull requests as plain text", async () => {
    setUp();
    await using _screen = await releasePage();
    const pulls = page.getByRole("list", { name: "Pull requests" });
    await expect
      .element(pulls.getByText("acme/shop-plugin#44 Fix missing refunds when busy"))
      .toBeVisible();
  });

  it("shows an error and asks nothing, access included, when the checks have no network", async () => {
    setUp();
    const spies = {
      releaseContent: vi.fn(state.api!.releaseContent),
      signal: vi.fn(state.api!.signal),
      promotion: vi.fn(state.api!.promotion),
    };
    state.api = { ...state.api!, ...spies };
    await using _screen = await render(<ReleaseChecks network="" releaseId="rel-1209" />, {
      router: "/deploy",
    });
    await expect.element(page.getByText(/The link names no network/)).toBeVisible();
    await expect
      .element(page.getByRole("button", { name: "Classify again" }))
      .not.toBeInTheDocument();
    expect(spies.releaseContent).not.toHaveBeenCalled();
    expect(state.accessLoads).toBe(0);
  });

  it("shows an error and asks nothing when the checks have no release id", async () => {
    setUp();
    const spies = {
      releaseContent: vi.fn(state.api!.releaseContent),
      signal: vi.fn(state.api!.signal),
      promotion: vi.fn(state.api!.promotion),
    };
    state.api = { ...state.api!, ...spies };
    await using _screen = await render(<ReleaseChecks network="north" releaseId="" />, {
      router: "/deploy",
    });
    await expect.element(page.getByText(/The link names no release/).first()).toBeVisible();
    expect(spies.releaseContent).not.toHaveBeenCalled();
    expect(spies.signal).not.toHaveBeenCalled();
    expect(spies.promotion).not.toHaveBeenCalled();
  });
});
