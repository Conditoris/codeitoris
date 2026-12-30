import type { ProjectView } from "@conditoris/client/memory";
import type {
  RouteProjectView,
  RouteRepoView,
  RouteTaskView,
  RouteView,
} from "@conditoris/client/route";
import { describe, expect, it } from "vite-plus/test";

import { placeOnMachine, routeStep } from "./routeModel";

// The backend names it "Global"; routing shows "Shared code".
const GLOBAL = { slug: "global", displayName: "Shared code" };
const ALPHA = { slug: "alpha", displayName: "Alpha" };

const routed = (slug: string, name: string): RouteProjectView => ({
  slug,
  name,
  kind: slug === "global" ? "global" : "network",
  reason: "Matched words in the prompt.",
});
const repo = (name: string, owner = "global"): RouteRepoView => ({
  repo: name,
  owner,
  matched: [],
});

const task = (mine: boolean, canJoin = true): RouteTaskView => ({
  id: "task-1",
  title: "Fix claim borders at region edges",
  project: "global",
  status: "active",
  owner: { id: mine ? "me" : "ana", name: mine ? "Me" : "Ana" },
  mine,
  canJoin,
  repos: ["acme/claims"],
  branches: [],
  lastActivityAt: "2026-12-14T09:00:00Z",
  why: "Same repository and words.",
});

const view = (patch: Partial<RouteView>): RouteView => ({
  project: routed("global", "Global"),
  confident: true,
  choices: [],
  repos: [repo("acme/claims")],
  tasks: [],
  action: "new-task",
  ranking: "keywords",
  ...patch,
});

describe("routeStep", () => {
  it("goes into the person's own matching task", () => {
    expect(routeStep(view({ action: "join-own", tasks: [task(true)], taskId: "task-1" }))).toEqual({
      kind: "go",
      to: { project: GLOBAL, repos: ["acme/claims"], taskId: "task-1" },
    });
  });

  it("offers to join a teammate's task, with a task of one's own as the other choice", () => {
    expect(
      routeStep(view({ action: "join-teammate", tasks: [task(false)], taskId: "task-1" })),
    ).toEqual({
      kind: "offer-join",
      task: task(false),
      join: { project: GLOBAL, repos: ["acme/claims"], taskId: "task-1" },
      own: { project: GLOBAL, repos: ["acme/claims"], taskId: null },
    });
  });

  it("never offers a task the person may not join", () => {
    expect(
      routeStep(view({ action: "join-teammate", tasks: [task(false, false)], taskId: "task-1" })),
    ).toEqual({ kind: "go", to: { project: GLOBAL, repos: ["acme/claims"], taskId: null } });
  });

  it("starts a new task in the routed project with every repository it needs, its own first", () => {
    expect(
      routeStep(
        view({
          project: routed("alpha", "Alpha"),
          repos: [
            repo("acme/alpha-core", "alpha"),
            repo("acme/claims"),
            repo("acme/alpha-core", "alpha"),
          ],
        }),
      ),
    ).toEqual({
      kind: "go",
      to: { project: ALPHA, repos: ["acme/alpha-core", "acme/claims"], taskId: null },
    });
  });

  it("needs no repositories for work that touches no code", () => {
    expect(routeStep(view({ needsCode: false }))).toEqual({
      kind: "go",
      to: { project: GLOBAL, repos: [], taskId: null, withoutCode: true },
    });
  });

  it("asks between the top two when the backend is not confident", () => {
    const choices = [routed("global", "Global"), routed("alpha", "Alpha")];
    expect(
      routeStep(
        view({
          action: "choose-project",
          confident: false,
          choices,
          repos: [repo("acme/claims"), repo("acme/alpha-core", "alpha")],
        }),
      ),
    ).toEqual({
      kind: "choose",
      candidates: [
        { project: GLOBAL, repos: ["acme/claims"], taskId: null },
        { project: ALPHA, repos: ["acme/alpha-core"], taskId: null },
      ],
    });
  });

  it("leaves the pick to the person when the prompt matched no project", () => {
    const choices = [routed("global", "Global"), routed("alpha", "Alpha"), routed("beta", "Beta")];
    expect(routeStep(view({ action: "choose-project", confident: false, choices }))).toEqual({
      kind: "ask",
    });
  });

  it("takes a lone choice without asking", () => {
    expect(
      routeStep(
        view({
          action: "choose-project",
          confident: false,
          choices: [routed("alpha", "Alpha")],
          repos: [],
        }),
      ),
    ).toEqual({ kind: "go", to: { project: ALPHA, repos: [], taskId: null } });
  });

  it("asks for the project when a choice lists none", () => {
    expect(routeStep(view({ action: "choose-project", confident: false }))).toEqual({
      kind: "ask",
    });
  });

  it("refuses with the backend's note when the person may not work there", () => {
    expect(
      routeStep(
        view({ action: "no-access", note: "You need develop on Alpha to start work there." }),
      ),
    ).toEqual({ kind: "refuse", message: "You need develop on Alpha to start work there." });
    expect(routeStep(view({ action: "no-access" }))).toEqual({
      kind: "refuse",
      message: "Your account can't start work in Shared code.",
    });
  });

  it("reads a task action whose task is missing as a new task in the project", () => {
    expect(routeStep(view({ action: "join-teammate", taskId: "gone" }))).toEqual({
      kind: "go",
      to: { project: GLOBAL, repos: ["acme/claims"], taskId: null },
    });
  });
});

describe("placeOnMachine", () => {
  const servers: ProjectView[] = [
    {
      slug: "global",
      displayName: "Global",
      repos: [{ name: "Acme/Claims" }, { name: "acme/core" }, { name: "acme/shops" }],
    },
    { slug: "alpha", displayName: "Alpha", repos: [{ name: "acme/alpha-core" }] },
  ];
  const globalProject = {
    id: "p-global",
    title: "Global",
    workspaceRoot: "/projects/Global",
    repositoryIdentity: null,
    trackedFolders: [
      { path: "/projects/Global/claims", name: "claims", discovered: true },
      { path: "/projects/Global/core", name: "core" },
    ],
  };
  const folderRepos = [
    { folder: "/projects/Global/claims", name: "acme/claims" },
    { folder: "/projects/Global/core", name: "acme/core" },
  ];
  const local = {
    servers,
    projects: [globalProject],
    folderRepos,
    taskThreads: [],
    serverProjectsRoot: "/projects",
  };

  it("gives a new task worktrees for its repositories in the server project", () => {
    expect(
      placeOnMachine({ project: GLOBAL, repos: ["acme/claims", "acme/core"], taskId: null }, local),
    ).toEqual({
      kind: "ready",
      project: globalProject,
      worktreePath: null,
      repositories: ["/projects/Global/claims", "/projects/Global/core"],
      taskId: null,
    });
  });

  it("reuses the worktree of the person's own task on this machine", () => {
    const taskThreads = [
      { taskId: "task-1", project: globalProject, worktreePath: "/worktrees/fix-claims" },
    ];
    expect(
      placeOnMachine(
        { project: GLOBAL, repos: ["acme/claims"], taskId: "task-1" },
        { ...local, taskThreads },
      ),
    ).toEqual({
      kind: "ready",
      project: globalProject,
      worktreePath: "/worktrees/fix-claims",
      repositories: null,
      taskId: "task-1",
    });
  });

  it("joins a task with fresh worktrees when this machine has none for it", () => {
    expect(
      placeOnMachine({ project: GLOBAL, repos: ["acme/claims"], taskId: "task-9" }, local),
    ).toMatchObject({ kind: "ready", worktreePath: null, taskId: "task-9" });
  });

  it("reads a task's repository under the wrong owner as the catalogue's, already on disk", () => {
    expect(
      placeOnMachine(
        { project: GLOBAL, repos: ["other-org/claims", "acme/claims"], taskId: "task-9" },
        local,
      ),
    ).toMatchObject({ kind: "ready", repositories: ["/projects/Global/claims"] });
  });

  it("never sets up a repository the catalogue does not know", () => {
    expect(
      placeOnMachine(
        { project: GLOBAL, repos: ["acme/claims", "acme/made-up"], taskId: "task-9" },
        local,
      ),
    ).toMatchObject({ kind: "ready", repositories: ["/projects/Global/claims"] });
    expect(
      placeOnMachine(
        { project: ALPHA, repos: ["acme/made-up", "other-org/alpha-core"], taskId: "task-9" },
        local,
      ),
    ).toMatchObject({ kind: "needs-setup", repos: ["acme/alpha-core"] });
  });

  it("needs setup for a server that is not on this machine", () => {
    expect(
      placeOnMachine({ project: ALPHA, repos: ["acme/alpha-core"], taskId: null }, local),
    ).toEqual({
      kind: "needs-setup",
      server: servers[1],
      repos: ["acme/alpha-core"],
    });
  });

  it("needs setup for a server missing a repository the work needs", () => {
    expect(
      placeOnMachine(
        { project: GLOBAL, repos: ["acme/claims", "acme/shops"], taskId: null },
        local,
      ),
    ).toMatchObject({
      kind: "needs-setup",
      repos: ["acme/claims", "acme/shops"],
    });
  });

  it("adds a network repository checked out elsewhere to work routed to the global project", () => {
    const withAlpha = {
      ...local,
      folderRepos: [
        ...folderRepos,
        { folder: "/projects/Alpha/alpha-core", name: "acme/alpha-core" },
      ],
    };
    expect(
      placeOnMachine(
        { project: GLOBAL, repos: ["acme/claims", "acme/alpha-core"], taskId: null },
        withAlpha,
      ),
    ).toMatchObject({ kind: "needs-setup", server: servers[0] });
    const tracked = {
      ...globalProject,
      trackedFolders: [
        ...globalProject.trackedFolders,
        { path: "/projects/Alpha/alpha-core", name: "alpha-core" },
      ],
    };
    expect(
      placeOnMachine(
        { project: GLOBAL, repos: ["acme/claims", "acme/alpha-core"], taskId: null },
        { ...withAlpha, projects: [tracked] },
      ),
    ).toMatchObject({
      kind: "ready",
      repositories: ["/projects/Global/claims", "/projects/Alpha/alpha-core"],
    });
  });

  it("needs setup when the only checkout is the person's own, outside the root", () => {
    const own = {
      ...local,
      folderRepos: [...folderRepos, { folder: "/code/shops", name: "acme/shops" }],
    };
    expect(
      placeOnMachine({ project: GLOBAL, repos: ["acme/claims", "acme/shops"], taskId: null }, own),
    ).toMatchObject({ kind: "needs-setup" });
  });

  it("never makes worktrees from a folder the project tracks outside the root", () => {
    const tracksOwn = {
      ...globalProject,
      trackedFolders: [
        { path: "/projects/Global/claims", name: "claims", discovered: true },
        { path: "/code/core", name: "core" },
      ],
    };
    expect(
      placeOnMachine(
        { project: GLOBAL, repos: ["acme/claims", "acme/core"], taskId: null },
        {
          ...local,
          projects: [tracksOwn],
          folderRepos: [folderRepos[0]!, { folder: "/code/core", name: "acme/core" }],
        },
      ),
    ).toMatchObject({ kind: "needs-setup" });
  });

  it("never places work in a same-named project outside the root", () => {
    const own = { ...globalProject, workspaceRoot: "/code/Global" };
    expect(
      placeOnMachine(
        { project: GLOBAL, repos: ["acme/claims"], taskId: null },
        { ...local, projects: [own] },
      ),
    ).toMatchObject({ kind: "needs-setup" });
  });

  it("refuses a project the member's catalogue does not list", () => {
    expect(
      placeOnMachine(
        { project: { slug: "beta", displayName: "Beta" }, repos: [], taskId: null },
        local,
      ),
    ).toEqual({ kind: "unknown", name: "Beta" });
  });
});
