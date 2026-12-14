import type { CodeitorisStatus } from "@conditoris/client/localApi";
import type { ProjectView } from "@conditoris/client/memory";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "../../index.css";
import { render } from "../../../test/render";

interface Project {
  readonly id: string;
  readonly environmentId: string;
  readonly title: string;
  readonly workspaceRoot: string;
  readonly repositoryIdentity: unknown;
  readonly trackedFolders?: ReadonlyArray<{ path: string; name: string }>;
}

const state = vi.hoisted(() => ({
  servers: [] as unknown[],
  projects: [] as Project[],
  folderRepos: [] as Array<{ folder: string; name: string }>,
  setUp:
    vi.fn<
      (
        server: { slug: string },
        repos: ReadonlyArray<string>,
        onStep?: (step: string) => void,
      ) => Promise<unknown>
    >(),
  moveInto: vi.fn<(project: Project, server: { slug: string }) => Promise<void>>(),
}));

vi.mock(import("../memberAccess"), async (original) => ({
  ...(await original()),
  loadCatalogProjects: async () => state.servers as ProjectView[],
}));
vi.mock(import("../codeitorisApi"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    codeitorisApi: { ...actual.codeitorisApi, folderRepos: async () => state.folderRepos },
  };
});
vi.mock("./useServerProjectSetup", () => ({
  useServerProjectSetup: () => ({
    newProjectsRoot: "D:\\Projects",
    setUp: state.setUp,
    moveInto: state.moveInto,
  }),
}));
vi.mock(import("~/state/entities"), async (original) => ({
  ...(await original()),
  useProjects: () => state.projects as never,
}));
vi.mock(import("~/state/environments"), async (original) => ({
  ...(await original()),
  usePrimaryEnvironmentId: () => "env-1" as never,
}));

import { useCodeitorisStatusStore } from "../codeitorisStatusStore";
import { ServerProjectsList } from "./ServerProjectsList";

// Opt in, since only a person looking at the states needs these. They land in the ignored __screenshots__.
const SHOTS = import.meta.env.VITE_ROUTING_SHOTS === "1";

const signedIn: CodeitorisStatus = {
  backendUrl: "https://backend.example.com",
  account: {
    state: "signed-in",
    session: { id: "s1", deviceLabel: "laptop", member: { id: "me", displayName: "Me" } } as never,
  },
  reachability: { reachable: true, checkedAt: "2026-12-14T00:00:00.000Z" },
  signIn: { phase: "idle" },
};

const identity = (owner: string, name: string) => ({
  canonicalKey: `github.com/${owner}/${name}`,
  locator: { source: "git-remote", remoteName: "origin", remoteUrl: "" },
  owner,
  name,
});

const globalProject: Project = {
  id: "p-global",
  environmentId: "env-1",
  title: "Global",
  workspaceRoot: "D:\\Projects\\Global",
  repositoryIdentity: null,
  trackedFolders: [
    { path: "D:\\Projects\\Global\\claims", name: "claims" },
    { path: "D:\\Projects\\Global\\core", name: "core" },
  ],
};
const coreCheckout: Project = {
  id: "p-core",
  environmentId: "env-1",
  title: "core-lib",
  workspaceRoot: "D:\\Code\\core-lib",
  repositoryIdentity: identity("acme", "alpha-core"),
};

function reset() {
  state.servers = [
    {
      slug: "global",
      displayName: "Global",
      repos: [{ name: "acme/claims" }, { name: "acme/core" }],
    },
    {
      slug: "alpha",
      displayName: "Alpha",
      repos: [
        { name: "acme/alpha-core" },
        { name: "acme/alpha-shops" },
        { name: "acme/alpha-maps" },
      ],
    },
    { slug: "beta", displayName: "Beta", repos: [{ name: "acme/beta-core" }] },
  ];
  state.projects = [globalProject, coreCheckout];
  state.folderRepos = [
    { folder: "D:\\Projects\\Global\\claims", name: "acme/claims" },
    { folder: "D:\\Projects\\Global\\core", name: "acme/core" },
    { folder: "D:\\Code\\core-lib", name: "acme/alpha-core" },
  ];
  state.setUp.mockReset();
  state.moveInto.mockReset();
  useCodeitorisStatusStore.setState({ status: signedIn, loadError: null });
}

async function show() {
  if (SHOTS) await page.viewport(900, 640);
  return render(
    <div className="w-[760px] bg-background p-8 text-foreground">
      <ServerProjectsList
        heading={<h2 className="font-semibold text-xl">Servers on this machine</h2>}
      />
    </div>,
    { router: false },
  );
}

const shot = async (name: string) => {
  if (SHOTS) await page.screenshot({ path: `__screenshots__/routing/${name}.png` });
};

const row = (title: string) => page.getByRole("listitem").filter({ hasText: title });

describe("ServerProjectsList", () => {
  it("lists each server with how much of it this machine has", async () => {
    reset();
    await using _screen = await show();
    await expect.element(row("Global").getByText("Ready")).toBeVisible();
    await expect.element(row("Alpha").getByText("Not set up")).toBeVisible();
    await expect.element(row("Global").getByRole("button")).not.toBeInTheDocument();
    await expect.element(page.getByText("Added as a single repository")).toBeVisible();
    await expect.element(page.getByRole("button", { name: "Move into Alpha" })).toBeVisible();
    await shot("10-servers");
  });

  it("sets up a server, shows each step, and keeps the clones that worked when one fails", async () => {
    reset();
    let fail = (_error: Error) => undefined as void;
    state.setUp.mockImplementation((_server, _repos, onStep) => {
      onStep?.("Cloning alpha-maps (2 of 2)");
      return new Promise((_resolve, reject) => (fail = reject));
    });
    await using _screen = await show();
    await userEvent.click(row("Alpha").getByRole("button", { name: "Set up" }));
    await expect.element(row("Alpha").getByText("Cloning alpha-maps (2 of 2)")).toBeVisible();
    await expect.element(row("Beta").getByRole("button", { name: "Set up" })).toBeDisabled();
    await shot("11-server-setting-up");
    expect(state.setUp).toHaveBeenCalledWith(
      expect.objectContaining({ slug: "alpha" }),
      ["acme/alpha-core", "acme/alpha-shops", "acme/alpha-maps"],
      expect.any(Function),
    );

    // Setup made the folder project and cloned alpha-shops before alpha-maps failed.
    state.projects = [
      ...state.projects,
      {
        id: "p-alpha",
        environmentId: "env-1",
        title: "Alpha",
        workspaceRoot: "D:\\Projects\\Alpha",
        repositoryIdentity: null,
        trackedFolders: [
          { path: "D:\\Code\\core-lib", name: "alpha-core" },
          { path: "D:\\Projects\\Alpha\\alpha-shops", name: "alpha-shops" },
        ],
      },
    ];
    state.folderRepos.push({
      folder: "D:\\Projects\\Alpha\\alpha-shops",
      name: "acme/alpha-shops",
    });
    fail(new Error("Couldn't clone acme/alpha-maps: Repository not found."));

    await expect
      .element(row("Alpha").getByRole("alert"))
      .toHaveTextContent("Couldn't clone acme/alpha-maps: Repository not found.");
    await expect.element(row("Alpha").getByText("Partly set up")).toBeVisible();
    await expect
      .element(row("Alpha").getByText("2 of 3 repositories", { exact: false }))
      .toBeVisible();
    await expect.element(row("Alpha").getByRole("button", { name: "Get the rest" })).toBeEnabled();
    await shot("12-server-partly-set-up");
  });

  it("moves a single-repository project into its server", async () => {
    reset();
    state.moveInto.mockImplementation(async () => {
      state.projects = [globalProject];
    });
    await using _screen = await show();
    await userEvent.click(page.getByRole("button", { name: "Move into Alpha" }));
    await expect.element(page.getByText("Added as a single repository")).not.toBeInTheDocument();
    expect(state.moveInto).toHaveBeenCalledWith(
      expect.objectContaining({ id: "p-core" }),
      expect.objectContaining({ slug: "alpha" }),
    );
  });

  it("says why a move failed and leaves the project where it was", async () => {
    reset();
    state.moveInto.mockRejectedValue(new Error("Couldn't add D:\\Code\\core-lib to Alpha."));
    await using _screen = await show();
    await userEvent.click(page.getByRole("button", { name: "Move into Alpha" }));
    await expect
      .element(row("core-lib").getByRole("alert"))
      .toHaveTextContent("Couldn't add D:\\Code\\core-lib to Alpha.");
    await expect.element(page.getByRole("button", { name: "Move into Alpha" })).toBeEnabled();
    await shot("13-move-failed");
  });
});
