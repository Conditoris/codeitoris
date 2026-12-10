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
  capability: "deploy" as "view" | "deploy",
}));

vi.mock(import("~/components/ui/sidebar"), async (original) => ({
  ...(await original()),
  SidebarInset: (({ children }: { children: ReactNode }) => <main>{children}</main>) as never,
}));
vi.mock(import("../memberAccess"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    loadMemberAccess: async () => {
      const networks = [
        { slug: "north", displayName: "North", capability: state.capability },
        { slug: "south", displayName: "South", capability: "view" as const },
      ];
      return { access: actual.memberAccess(networks, []), networks, projects: [] };
    },
  };
});
vi.mock(import("./deployApi"), async (original) => {
  const actual = await original();
  const forward = <K extends keyof DeployApi>(key: K) =>
    ((...args: never[]) =>
      (state.api![key] as (...a: never[]) => unknown)(...args)) as DeployApi[K];
  return {
    ...actual,
    deployApi: {
      overview: forward("overview"),
      actions: forward("actions"),
      action: forward("action"),
      confirm: (id: string, request: ConfirmRequest) => {
        state.requests.push(request);
        return state.api!.confirm(id, request);
      },
      askSecondConfirmer: forward("askSecondConfirmer"),
      askAgentAgain: forward("askAgentAgain"),
      changelog: forward("changelog"),
      saveChangelog: forward("saveChangelog"),
    },
  };
});

import { CodeitorisApiError } from "../codeitorisApi";
import { useCodeitorisStatusStore } from "../codeitorisStatusStore";
import { usePendingActionsStore } from "./pendingActionsStore";
import { ChangelogPage } from "./ChangelogPage";
import { ConfirmPage } from "./ConfirmPage";
import { DeployPage } from "./DeployPage";
import { createStubDeployApi, HOSTILE_ISSUE_TITLE, HOSTILE_READING } from "./deployStub";

const signedIn: CodeitorisStatus = {
  backendUrl: "https://backend.example.com",
  account: { state: "signed-in", session: null },
  reachability: { reachable: true, checkedAt: "2026-01-01T00:00:00.000Z" },
  signIn: { phase: "idle" },
};

function setUp(capability: "view" | "deploy" = "deploy") {
  state.api = createStubDeployApi();
  state.requests = [];
  state.capability = capability;
  useCodeitorisStatusStore.setState({ status: signedIn, loadError: null });
}

const confirm = (id: string) => {
  setUp();
  return render(<ConfirmPage actionId={id} />, { router: "/deploy" });
};
const deployTab = (capability: "view" | "deploy" = "deploy") => {
  setUp(capability);
  return render(<DeployPage />, { router: "/deploy" });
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
      .element(rules.getByText("shop-plugin/src/main/resources/db/V12__refunds.sql"))
      .toBeVisible();
  });

  it("confirms a production deploy from the keyboard, typing the environment name", async () => {
    await using _screen = await confirm("act-deploy");
    const typed = page.getByRole("textbox", { name: "Type production to confirm" });
    await expect.element(typed).toBeVisible();
    await expect.element(page.getByText("Type production to confirm.")).toBeVisible();
    await userEvent.click(typed);
    await userEvent.keyboard("production{Enter}");
    await expect.element(page.getByText(/You confirmed first/)).toBeVisible();
    await expect.element(page.getByText(/for a second person with deploy on north/)).toBeVisible();
    expect(state.requests).toEqual([{ parameterHash: "c41f09e2", typedEnvironment: "production" }]);
    await expect.element(page.getByRole("form", { name: "Confirm" })).not.toBeInTheDocument();
  });

  it("warns about players and schedules for later from the keyboard", async () => {
    await using _screen = await confirm("act-deploy");
    await expect
      .element(page.getByText(/112 players are online, above the threshold of 80/))
      .toBeVisible();
    await userEvent.click(page.getByRole("radio", { name: "Deploy now" }));
    await userEvent.keyboard("{ArrowDown}");
    const at = page.getByLabelText("Start at");
    await expect.element(at).toBeVisible();
    await userEvent.fill(at, "2031-01-02T04:00");
    await userEvent.click(page.getByRole("textbox", { name: "Type production to confirm" }));
    await userEvent.keyboard("production{Enter}");
    await expect.element(page.getByText(/You confirmed first/)).toBeVisible();
    expect(state.requests[0]?.startAt).toBe(new Date("2031-01-02T04:00").toISOString());
  });

  it("shows who confirmed first and the time left", async () => {
    await using _screen = await confirm("act-hotpatch");
    await expect.element(page.getByText(/Sam confirmed first/)).toBeVisible();
    await expect.element(page.getByText(/2\d minutes left for a second person/)).toBeVisible();
    await expect
      .element(page.getByRole("button", { name: "Give the second confirmation" }))
      .toBeVisible();
  });

  it("needs a written reason to override a failed smoke run", async () => {
    await using _screen = await confirm("act-smoke");
    const button = page.getByRole("button", { name: "Confirm", exact: true });
    await expect.element(button).toHaveAttribute("aria-disabled", "true");
    await expect
      .element(page.getByText("Write why the failed smoke run should be overridden."))
      .toBeVisible();
    await userEvent.fill(
      page.getByRole("textbox", { name: "Why override the failed smoke run?" }),
      "The failing step is a known flaky test.",
    );
    await userEvent.fill(
      page.getByRole("textbox", { name: "Type production to confirm" }),
      "production",
    );
    await expect.element(button).toHaveAttribute("aria-disabled", "false");
  });

  it("asks for one line of reason on a rollback", async () => {
    await using _screen = await confirm("act-rollback");
    await expect
      .element(page.getByText("Write one line on why you're rolling back."))
      .toBeVisible();
  });

  it("says an expired action expired and offers to ask the agent again", async () => {
    await using _screen = await confirm("act-expired");
    await expect.element(page.getByText(/This action expired/)).toBeVisible();
    await page.getByRole("button", { name: "Ask the agent again" }).click();
    await expect.element(page.getByText(/Asked. The agent's new proposal/)).toBeVisible();
    await expect.element(page.getByRole("form", { name: "Confirm" })).not.toBeInTheDocument();
  });

  it("says which check stopped a scheduled deploy", async () => {
    await using _screen = await confirm("act-did-not-start");
    await expect.element(page.getByText(/because too many players were online/)).toBeVisible();
  });

  it("asks for the environment name on staging too", async () => {
    await using _screen = await confirm("act-promotion");
    await expect
      .element(page.getByRole("textbox", { name: "Type staging to confirm" }))
      .toBeVisible();
    await expect.element(page.getByText("Type staging to confirm.")).toBeVisible();
  });

  it("tells the proposer why they can't confirm, instead of offering the control", async () => {
    await using _screen = await confirm("act-own");
    await expect
      .element(page.getByText("You proposed this, so someone else has to confirm it."))
      .toBeVisible();
    await expect.element(page.getByRole("form", { name: "Confirm" })).not.toBeInTheDocument();
  });

  it("tells a member without deploy why they can't confirm", async () => {
    setUp();
    const stub = state.api!;
    state.api = {
      ...stub,
      action: async (id) => ({ ...(await stub.action(id)), viewerCanDeploy: false }),
    };
    await using _screen = await render(<ConfirmPage actionId="act-dashboard" />, {
      router: "/deploy",
    });
    await expect
      .element(page.getByText("You need deploy on this network to confirm it."))
      .toBeVisible();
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
    await using _screen = await render(<ConfirmPage actionId="act-dashboard" />, {
      router: "/deploy",
    });
    await userEvent.click(page.getByRole("textbox", { name: "Type production to confirm" }));
    await userEvent.keyboard("production{Enter}");
    await expect.element(page.getByText("You need deploy.")).toBeVisible();
    expect(recheck).toHaveBeenCalledOnce();
  });

  it("shows a dashboard proposal's frozen settings", async () => {
    await using _screen = await confirm("act-dashboard");
    await expect.element(page.getByText("survival max players")).toBeVisible();
    await expect.element(page.getByText("150")).toBeVisible();
  });
});

describe("the Deploy tab", () => {
  it("offers only the networks the member can deploy", async () => {
    await using _screen = await deployTab();
    await expect
      .element(page.getByRole("heading", { name: "Players on north have 2026.12.02-1" }))
      .toBeVisible();
    await userEvent.click(page.getByRole("combobox", { name: "Network" }));
    await expect.element(page.getByRole("option", { name: "North" })).toBeVisible();
    await expect.element(page.getByRole("option", { name: "South" })).not.toBeInTheDocument();
  });

  it("marks stale data and shows a partly finished deploy with its safe next step", async () => {
    await using _screen = await deployTab();
    await expect.element(page.getByText(/Stale since/)).toBeVisible();
    const servers = page.getByRole("list", { name: "Servers in job-318" });
    await expect.element(servers.getByText(": survival-01, survival-02")).toBeVisible();
    await expect
      .element(page.getByText(/Leave the job paused and look at survival-03/))
      .toBeVisible();
    await expect.element(page.getByText(/too many players were online/)).toBeVisible();
    await expect
      .element(page.getByText("Crates gave double rewards after the restart."))
      .toBeVisible();
  });

  it("shows Sentry's signal and a spike's top issues as plain text", async () => {
    await using screen = await deployTab();
    await expect
      .element(page.getByText("Error spike, 3 new issues, 1 regression").first())
      .toBeVisible();
    const issues = page.getByRole("list", { name: "Top Sentry issues" });
    await expect.element(issues).toBeVisible();
    expect(issues.element().textContent).toContain(HOSTILE_ISSUE_TITLE);
    expect(issues.element().querySelectorAll("a, strong")).toHaveLength(0);
    expect(screen.container.querySelectorAll('a[href^="https://example.com"]')).toHaveLength(0);
    await expect.element(issues.getByRole("button", { name: "Open in Sentry" })).toBeVisible();
    expect(issues.getByRole("button", { name: "Open in Sentry" }).elements()).toHaveLength(1);
  });

  it("is empty for a member without deploy anywhere", async () => {
    await using _screen = await deployTab("view");
    await expect.element(page.getByText("No network to deploy")).toBeVisible();
  });
});

describe("the changelog screen", () => {
  it("adds a left-out PR, saves the edit and offers a copy", async () => {
    setUp();
    await using _screen = await render(<ChangelogPage releaseId="rel-09" />, { router: "/deploy" });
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
    await using _screen = await render(<ChangelogPage releaseId="rel-09" />, {
      router: "/deploy/changelog/rel-09",
    });
    const text = page.getByRole("textbox", { name: "Discord text" });
    await userEvent.fill(text, "Edited but not saved");
    await expect.element(page.getByText(/Copy gives the saved text/)).toBeVisible();
    await page.getByRole("link", { name: "Back to Deploy" }).click();
    await expect.element(page.getByText("Your edits aren't saved. Leave anyway?")).toBeVisible();
    await page.getByRole("button", { name: "Stay" }).click();
    await expect.element(text).toHaveValue("Edited but not saved");
  });
});
