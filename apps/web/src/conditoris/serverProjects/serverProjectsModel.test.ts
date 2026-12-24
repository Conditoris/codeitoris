import type { ProjectView } from "@conditoris/client/memory";
import { describe, expect, it, vi } from "vite-plus/test";

import { setUpServerProject, type SetupOps } from "./setupServerProject";
import {
  type LocalProject,
  planSetup,
  repoFolders,
  serverFolder,
  serverProjectFor,
} from "./serverProjectsModel";

const GLOBAL: ProjectView = {
  slug: "global",
  displayName: "Global",
  repos: [{ name: "Acme/Core" }, { name: "acme/claims" }, { name: "other/claims" }],
};
const ALPHA: ProjectView = {
  slug: "alpha",
  displayName: "Alpha",
  repos: [{ name: "acme/alpha-core" }],
};

const identity = (owner: string, name: string) => ({
  canonicalKey: `github.com/${owner}/${name}`,
  locator: { source: "git-remote" as const, remoteName: "origin", remoteUrl: "" },
  owner,
  name,
});

describe("serverProjectFor", () => {
  const folder: LocalProject = { title: "Global", workspaceRoot: "D:\\Projects\\Global" };

  it("finds the folder project named after the server", () => {
    expect(serverProjectFor(GLOBAL, [folder], "D:\\Projects")).toBe(folder);
  });

  it("finds it by folder after a rename", () => {
    const renamed = { ...folder, title: "Shared code" };
    expect(serverProjectFor(GLOBAL, [renamed], "D:\\Projects")).toBe(renamed);
  });

  it("never takes a checkout of one repository, an archived project or scratch", () => {
    const checkout = { ...folder, repositoryIdentity: identity("acme", "core") };
    const archived = { ...folder, archivedAt: "2026-12-01T00:00:00Z" };
    expect(serverProjectFor(GLOBAL, [checkout, archived], "D:\\Projects")).toBeNull();
  });

  it("never takes the person's own project outside the root, even with the server's name", () => {
    const own: LocalProject = { title: "Global", workspaceRoot: "D:\\Dev\\Conditoris" };
    const sibling: LocalProject = { title: "Global", workspaceRoot: "D:\\Projects-old\\Global" };
    expect(serverProjectFor(GLOBAL, [own, sibling], "D:\\Projects")).toBeNull();
    expect(serverProjectFor(GLOBAL, [folder], null)).toBeNull();
  });

  it("puts a new server folder under the root", () => {
    expect(serverFolder("D:\\Projects\\", ALPHA)).toBe("D:\\Projects\\Alpha");
    expect(serverFolder("/home/me/projects", ALPHA)).toBe("/home/me/projects/Alpha");
  });
});

describe("planSetup", () => {
  it("keeps what the project holds, tracks checkouts under the root and clones the rest once", () => {
    const existing: LocalProject = {
      title: "Global",
      workspaceRoot: "/p/Global",
      trackedFolders: [{ path: "/p/Global/claims", name: "claims" }],
    };
    const plan = planSetup({
      server: GLOBAL,
      repos: ["acme/claims", "Acme/Core", "acme/core", "other/claims", "acme/shops"],
      existing,
      folderRepos: [
        { folder: "/p/Global/claims", name: "acme/claims" },
        { folder: "/p/Alpha/core-lib", name: "acme/core" },
      ],
      root: "/p",
    });
    expect(plan).toEqual({
      folder: "/p/Global",
      present: ["acme/claims"],
      track: [{ repo: "Acme/Core", path: "/p/Alpha/core-lib" }],
      found: [],
      untrack: [],
      clone: [
        { repo: "other/claims", path: "/p/Global/claims" },
        { repo: "acme/shops", path: "/p/Global/shops" },
      ],
    });
  });

  it("clones instead of using the person's own checkout outside the root", () => {
    const plan = planSetup({
      server: GLOBAL,
      repos: ["acme/core", "acme/claims"],
      existing: null,
      folderRepos: [
        { folder: "D:\\Dev\\Conditoris\\core", name: "acme/core" },
        { folder: "D:\\Projects-old\\claims", name: "acme/claims" },
      ],
      root: "D:\\Projects",
    });
    expect(plan).toMatchObject({
      track: [],
      found: [],
      clone: [
        { repo: "acme/core", path: "D:\\Projects\\Global\\core" },
        { repo: "acme/claims", path: "D:\\Projects\\Global\\claims" },
      ],
    });
  });

  it("names a clone after its owner when another repository took the name", () => {
    const plan = planSetup({
      server: GLOBAL,
      repos: ["acme/claims", "other/claims"],
      existing: null,
      folderRepos: [],
      root: "/p",
    });
    expect(plan.clone.map((entry) => entry.path)).toEqual([
      "/p/Global/claims",
      "/p/Global/other-claims",
    ]);
  });
});

describe("planSetup with a checkout the server has not listed", () => {
  it("rescans a repository already in the folder instead of cloning over it", () => {
    const plan = planSetup({
      server: GLOBAL,
      repos: ["acme/claims"],
      existing: { title: "Global", workspaceRoot: "/p/Global" },
      folderRepos: [{ folder: "/p/Global/claims", name: "acme/claims" }],
      root: "/p",
    });
    expect(plan).toMatchObject({ found: ["/p/Global/claims"], track: [], clone: [] });
  });
});

describe("repoFolders", () => {
  it("counts only folders under the root, never a tracked checkout outside it", () => {
    const project: LocalProject = {
      title: "Global",
      workspaceRoot: "/p/Global",
      trackedFolders: [
        { path: "/p/Global/claims", name: "claims" },
        { path: "/code/core", name: "core" },
      ],
    };
    const folders = repoFolders(
      project,
      [
        { folder: "/p/Global/claims", name: "acme/claims" },
        { folder: "/code/core", name: "acme/core" },
      ],
      "/p",
    );
    expect([...folders]).toEqual([["acme/claims", "/p/Global/claims"]]);
  });
});

describe("setUpServerProject", () => {
  interface Project extends LocalProject {
    readonly id: string;
  }

  function fakeOps(initial: Project[], folderRepos: Array<{ folder: string; name: string }>) {
    const log: string[] = [];
    const tracking: string[][] = [];
    const projects = [...initial];
    const ops: SetupOps<Project> = {
      projects: () => projects,
      createProject: async (folder, title) => {
        log.push(`create ${folder}`);
        const project = { id: "new", title, workspaceRoot: folder };
        projects.push(project);
        return project;
      },
      folderRepos: async () => folderRepos,
      track: async (_project, folders) => {
        log.push(`track ${folders.map((folder) => folder.path).join(",")}`);
      },
      clone: async (repo, path) => {
        if (repo === "acme/broken") throw new Error("access denied");
        log.push(`clone ${repo} ${path}`);
      },
      rescan: async (_project, folders, paths) => {
        tracking.push(folders.map((folder) => folder.path));
        log.push(`rescan ${paths.join(",")}`);
      },
    };
    return { ops, log, tracking };
  }

  it("creates the folder project, adds checkouts under the root and clones only what is missing", async () => {
    const { ops, log } = fakeOps([], [{ folder: "/p/Alpha/core", name: "acme/core" }]);
    const steps: string[] = [];
    const project = await setUpServerProject(
      { server: GLOBAL, repos: ["acme/core", "acme/claims"], root: "/p" },
      ops,
      (step) => steps.push(step),
    );
    expect(project.workspaceRoot).toBe("/p/Global");
    expect(log).toEqual([
      "create /p/Global",
      "track /p/Alpha/core",
      "clone acme/claims /p/Global/claims",
      "rescan /p/Global/claims",
    ]);
    expect(steps).toEqual(["Adding Global", "Adding core", "Cloning claims (0 of 1 done)"]);
  });

  it("leaves the person's own project and checkouts alone and sets up under the root", async () => {
    const own = { id: "own", title: "Global", workspaceRoot: "D:\\Dev\\Conditoris" };
    const { ops, log } = fakeOps(
      [own],
      [
        { folder: "D:\\Dev\\Conditoris", name: "acme/core" },
        { folder: "D:\\Dev\\Conditoris\\claims", name: "acme/claims" },
      ],
    );
    const project = await setUpServerProject(
      { server: GLOBAL, repos: ["acme/core", "acme/claims"], root: "D:\\Codeitoris\\projects" },
      ops,
    );
    expect(project).not.toBe(own);
    expect(log).toEqual([
      "create D:\\Codeitoris\\projects\\Global",
      "clone acme/core D:\\Codeitoris\\projects\\Global\\core",
      "clone acme/claims D:\\Codeitoris\\projects\\Global\\claims",
      "rescan D:\\Codeitoris\\projects\\Global\\core,D:\\Codeitoris\\projects\\Global\\claims",
    ]);
  });

  it("stops tracking the person's own checkout and clones the repository under the root", async () => {
    const existing = {
      id: "g",
      title: "Global",
      workspaceRoot: "/p/Global",
      trackedFolders: [
        { path: "/p/Global/claims", name: "claims", discovered: true },
        { path: "/p/Alpha/shops", name: "shops" },
        { path: "/code/core", name: "core" },
      ],
    };
    const { ops, log, tracking } = fakeOps(
      [existing],
      [
        { folder: "/p/Global/claims", name: "acme/claims" },
        { folder: "/p/Alpha/shops", name: "acme/shops" },
        { folder: "/code/core", name: "acme/core" },
      ],
    );
    await setUpServerProject(
      { server: GLOBAL, repos: ["acme/claims", "acme/core"], root: "/p" },
      ops,
    );
    expect(log).toEqual(["clone acme/core /p/Global/core", "rescan /p/Global/core"]);
    expect(tracking).toEqual([["/p/Alpha/shops"]]);
  });

  it("does nothing on disk for a server already set up", async () => {
    const existing = {
      id: "g",
      title: "Global",
      workspaceRoot: "/p/Global",
      trackedFolders: [{ path: "/p/Global/core", name: "core" }],
    };
    const { ops, log } = fakeOps([existing], [{ folder: "/p/Global/core", name: "acme/core" }]);
    expect(
      await setUpServerProject({ server: GLOBAL, repos: ["acme/core"], root: "/p" }, ops),
    ).toBe(existing);
    expect(log).toEqual([]);
  });

  it("keeps the clones that worked and fails with the ones that did not", async () => {
    const { ops, log } = fakeOps([], []);
    await expect(
      setUpServerProject(
        { server: GLOBAL, repos: ["acme/broken", "acme/claims"], root: "/p" },
        ops,
      ),
    ).rejects.toThrow("Couldn't clone acme/broken into /p/Global/broken: access denied");
    expect(log).toContain("rescan /p/Global/claims");
  });

  it("clones up to three repositories at once", async () => {
    const { ops } = fakeOps([], []);
    const finish: Array<() => void> = [];
    const started: string[] = [];
    const steps: string[] = [];
    const setup = setUpServerProject(
      { server: GLOBAL, repos: ["acme/a", "acme/b", "acme/c", "acme/d"], root: "/p" },
      {
        ...ops,
        clone: (repo) => {
          started.push(repo);
          return new Promise((resolve) => finish.push(resolve));
        },
      },
      (step) => steps.push(step),
    );
    await vi.waitFor(() => expect(started).toEqual(["acme/a", "acme/b", "acme/c"]));
    finish[1]!();
    await vi.waitFor(() => expect(started).toHaveLength(4));
    expect(steps.at(-1)).toBe("Cloning a, c, d (1 of 4 done)");
    for (const done of finish) done();
    await setup;
  });

  it("finds the first setup's clones when the same server is set up twice at once", async () => {
    const onDisk: Array<{ folder: string; name: string }> = [];
    const { ops, log } = fakeOps([], onDisk);
    const cloning: SetupOps<Project> = {
      ...ops,
      clone: async (repo, path) => {
        await ops.clone(repo, path);
        onDisk.push({ folder: path, name: repo });
      },
    };
    const input = { server: GLOBAL, repos: ["acme/claims"], root: "/p" };
    await Promise.all([setUpServerProject(input, cloning), setUpServerProject(input, cloning)]);
    expect(log.filter((entry) => entry.startsWith("clone"))).toHaveLength(1);
    expect(log.filter((entry) => entry.startsWith("create"))).toHaveLength(1);
  });
});
