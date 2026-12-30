import type { CodeitorisStatus } from "@conditoris/client/localApi";
import type { ProjectView } from "@conditoris/client/memory";
import type { RouteRequest, RouteTaskView, RouteView } from "@conditoris/client/route";
import { useState } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "../../index.css";
import { render } from "../../../test/render";

interface Project {
  readonly id: string;
  readonly environmentId: string;
  readonly title: string;
  readonly workspaceRoot: string;
  readonly repositoryIdentity: null;
  readonly trackedFolders: ReadonlyArray<{ path: string; name: string }>;
}

const state = vi.hoisted(() => ({
  servers: [] as unknown[],
  projects: [] as Project[],
  folderRepos: [] as Array<{ folder: string; name: string }>,
  sessions: [] as unknown[],
  shells: [] as unknown[],
  route: vi.fn<(request: RouteRequest) => Promise<RouteView>>(),
  joinOnOpen: vi.fn<(thread: string, taskId: string) => Promise<void>>(async () => undefined),
  setUp:
    vi.fn<
      (
        server: unknown,
        repos: ReadonlyArray<string>,
        onStep: (step: string) => void,
      ) => Promise<unknown>
    >(),
  moved: [] as string[],
  contexts: [] as unknown[],
  prompt: "Adjust claim borders to stop at region edges",
}));

vi.mock("./routeApi", () => ({
  routeApi: {
    route: (request: RouteRequest) => state.route(request),
    joinOnOpen: (thread: string, taskId: string) => state.joinOnOpen(thread, taskId),
  },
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
vi.mock(import("../board/boardApi"), async (original) => {
  const actual = await original();
  return { boardApi: { ...actual.boardApi, sessions: async () => state.sessions as never } };
});
vi.mock(import("../tickets/ticketsApi"), () => ({
  ticketsApi: { mine: async () => ({ state: "ready", tickets: [] }) } as never,
}));
vi.mock("../serverProjects/useServerProjectSetup", () => ({
  useServerProjectSetup: () => ({
    root: "D:\\Projects",
    setUp: (server: unknown, repos: ReadonlyArray<string>, onStep: (step: string) => void) =>
      state.setUp(server, repos, onStep),
  }),
}));
vi.mock(import("~/state/entities"), async (original) => ({
  ...(await original()),
  useProjects: () => state.projects as never,
  readProjects: () => state.projects as never,
  readProject: ((ref: { projectId: string }) =>
    state.projects.find((project) => project.id === ref.projectId) ?? null) as never,
  readThreadShells: () => state.shells as never,
}));
vi.mock(import("~/lib/moveDraftToProject"), () => ({
  moveDraftToProject: ((_draftId: string, project: Project) => {
    state.moved.push(project.title);
    return true;
  }) as never,
}));
vi.mock(import("~/composerDraftStore"), () => {
  const drafts = {
    getDraftSession: () => ({
      threadId: "thread-new",
      environmentId: "env-1",
      projectId: "p-scratch",
      promotedTo: null,
    }),
    getComposerDraft: () => ({ prompt: state.prompt }),
    setDraftThreadContext: (_draftId: string, context: unknown) => state.contexts.push(context),
  };
  const useComposerDraftStore = Object.assign(
    (select: (value: typeof drafts) => unknown) => select(drafts),
    { getState: () => drafts },
  );
  return { useComposerDraftStore } as never;
});

import type { DraftId } from "~/composerDraftStore";
import { Button } from "~/components/ui/button";

import { CodeitorisApiError } from "../codeitorisApi";
import { useCodeitorisStatusStore } from "../codeitorisStatusStore";
import { DraftGetStarted } from "../tickets/DraftGetStarted";
import { routeBeforeSend } from "./draftRouting";
import { useRoutingStore } from "./routingStore";
import { ServerHeroHeading } from "./ServerHeroHeading";

// Opt in, since only a person looking at the states needs these. They land in the ignored __screenshots__.
const SHOTS = import.meta.env.VITE_ROUTING_SHOTS === "1";
const DRAFT = "draft-1" as DraftId;

const signedIn: CodeitorisStatus = {
  backendUrl: "https://backend.example.com",
  account: {
    state: "signed-in",
    session: {
      id: "s1",
      deviceLabel: "laptop",
      member: { id: "me", displayName: "Me" },
    } as never,
  },
  reachability: { reachable: true, checkedAt: "2026-12-14T00:00:00.000Z" },
  signIn: { phase: "idle" },
};

const GLOBAL = { slug: "global", displayName: "Global" };
const ALPHA = { slug: "alpha", displayName: "Alpha" };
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
const routed = (slug: string, name: string) => ({
  slug,
  name,
  kind: slug === "global" ? ("global" as const) : ("network" as const),
  reason: "Matched words in the prompt.",
});
const claimsTask = (mine: boolean): RouteTaskView => ({
  id: "task-1",
  title: "Fix claim borders at region edges",
  project: "global",
  status: "active",
  owner: mine ? { id: "me", name: "Me" } : { id: "ana", name: "Ana" },
  mine,
  canJoin: true,
  repos: ["acme/claims"],
  branches: [],
  lastActivityAt: "2026-12-14T09:00:00Z",
  why: "Same repository and words.",
});
/** A confident answer for `slug`, with the repositories it owns. */
const answer = (
  slug: string,
  name: string,
  repos: ReadonlyArray<string>,
  patch: Partial<RouteView> = {},
): RouteView => ({
  project: routed(slug, name),
  confident: true,
  choices: [],
  repos: repos.map((repo) => ({ repo, owner: slug, matched: [] })),
  tasks: [],
  action: "new-task",
  ranking: "keywords",
  ...patch,
});

/** The composer's send as the seam in `useComposerSend` runs it, counting what is sent. */
function Harness() {
  const [sent, setSent] = useState(0);
  const send = async () => {
    const routed = routeBeforeSend(DRAFT);
    if (routed !== null && !(await routed)) return;
    setSent((count) => count + 1);
  };
  return (
    <div className="flex min-h-[640px] w-[960px] flex-col items-center justify-center bg-background px-16 text-foreground">
      <div className="w-full max-w-3xl">
        <ServerHeroHeading
          draftId={DRAFT}
          upstream={
            <h1 className="w-full text-center font-normal text-3xl tracking-tight">
              What should we build in core-lib?
            </h1>
          }
        />
        <div className="relative mt-8 w-full">
          <div className="flex min-h-28 flex-col justify-between rounded-3xl border bg-card p-4 shadow-xs">
            <p className="text-sm">{state.prompt}</p>
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground text-xs">Claude Opus · Plan</span>
              <Button size="sm" onClick={() => void send()}>
                Send
              </Button>
            </div>
          </div>
          <div className="absolute inset-x-0 top-full pt-4">
            <DraftGetStarted draftId={DRAFT} />
          </div>
        </div>
        <output aria-label="Sent" className="sr-only">
          {sent}
        </output>
      </div>
    </div>
  );
}

function reset() {
  state.servers = [
    { ...GLOBAL, repos: [{ name: "acme/claims" }, { name: "acme/core" }, { name: "acme/shops" }] },
    { ...ALPHA, repos: [{ name: "acme/alpha-core" }] },
  ];
  state.projects = [globalProject];
  state.folderRepos = [
    { folder: "D:\\Projects\\Global\\claims", name: "acme/claims" },
    { folder: "D:\\Projects\\Global\\core", name: "acme/core" },
  ];
  state.sessions = [];
  state.shells = [];
  state.route.mockReset();
  state.joinOnOpen.mockClear();
  state.setUp.mockReset();
  state.moved = [];
  state.contexts = [];
  useRoutingStore.setState({ phases: {}, picked: {} });
  useCodeitorisStatusStore.setState({ status: signedIn, loadError: null });
}

async function show() {
  if (SHOTS) await page.viewport(1040, 720);
  return render(<Harness />, { router: "/" });
}

const shot = async (name: string) => {
  if (SHOTS) await page.screenshot({ path: `__screenshots__/routing/${name}.png` });
};

const send = () => userEvent.click(page.getByRole("button", { name: "Send" }));
const sentCount = () => Number(page.getByLabelText("Sent").element().textContent);

describe("prompt routing on the start screen", () => {
  it("talks about servers, not repositories, and needs none picked", async () => {
    reset();
    await using _screen = await show();
    await expect
      .element(page.getByRole("heading", { name: "What should we build?" }))
      .toBeVisible();
    await expect.element(page.getByText("Codeitoris finds the server and task.")).toBeVisible();
    expect(page.getByText("core-lib").query()).toBeNull();
    await shot("01-start");
  });

  it("starts in the person's own matching task, reusing its worktree", async () => {
    reset();
    state.sessions = [
      {
        id: "s-old",
        memberId: "me",
        memberName: "Me",
        device: "laptop",
        status: "idle",
        taskId: "task-1",
        lastSeenAt: "2026-12-14T00:00:00Z",
        mine: true,
        thread: "thread-old",
      },
    ];
    state.shells = [
      {
        id: "thread-old",
        environmentId: "env-1",
        projectId: "p-global",
        worktreePath: "D:\\worktrees\\fix-claims",
      },
    ];
    state.route.mockResolvedValue(
      answer("global", "Global", ["acme/claims"], {
        action: "join-own",
        tasks: [claimsTask(true)],
        taskId: "task-1",
      }),
    );
    await using _screen = await show();
    await send();
    await vi.waitFor(() => expect(sentCount()).toBe(1));
    expect(state.moved).toEqual(["Global"]);
    expect(state.contexts).toEqual([
      {
        envMode: "worktree",
        workspaceExplicit: true,
        worktreePath: "D:\\worktrees\\fix-claims",
        worktreeRepositories: null,
      },
    ]);
    expect(state.joinOnOpen).toHaveBeenCalledWith("thread-new", "task-1");
  });

  it("names a teammate's task and its owner, and joins only when asked", async () => {
    reset();
    state.route.mockResolvedValue(
      answer("global", "Global", ["acme/claims"], {
        action: "join-teammate",
        tasks: [claimsTask(false)],
        taskId: "task-1",
      }),
    );
    await using _screen = await show();
    await send();
    await expect.element(page.getByText(/is Ana's task\. Joining lets Ana know\./)).toBeVisible();
    await expect.element(page.getByRole("button", { name: "Join" })).toHaveFocus();
    expect(sentCount()).toBe(0);
    expect(state.joinOnOpen).not.toHaveBeenCalled();
    await shot("02-teammate-task");
    await userEvent.click(page.getByRole("button", { name: "Join" }));
    await vi.waitFor(() => expect(sentCount()).toBe(1));
    expect(state.joinOnOpen).toHaveBeenCalledWith("thread-new", "task-1");
    expect(state.contexts).toEqual([
      {
        envMode: "worktree",
        workspaceExplicit: true,
        worktreePath: null,
        worktreeRepositories: ["D:\\Projects\\Global\\claims"],
      },
    ]);
  });

  it("starts a task of one's own beside a teammate's without joining it", async () => {
    reset();
    state.route.mockResolvedValue(
      answer("global", "Global", ["acme/claims"], {
        action: "join-teammate",
        tasks: [claimsTask(false)],
        taskId: "task-1",
      }),
    );
    await using _screen = await show();
    await send();
    await userEvent.click(page.getByRole("button", { name: "Start my own" }));
    await vi.waitFor(() => expect(sentCount()).toBe(1));
    expect(state.joinOnOpen).not.toHaveBeenCalled();
  });

  it("starts a new task in the routed project with worktrees for its repositories", async () => {
    reset();
    state.route.mockResolvedValue(answer("global", "Global", ["acme/claims", "acme/core"]));
    await using _screen = await show();
    await send();
    await vi.waitFor(() => expect(sentCount()).toBe(1));
    expect(state.route).toHaveBeenCalledWith({ prompt: state.prompt, project: null });
    expect(state.contexts).toEqual([
      {
        envMode: "worktree",
        workspaceExplicit: true,
        worktreePath: null,
        worktreeRepositories: ["D:\\Projects\\Global\\claims", "D:\\Projects\\Global\\core"],
      },
    ]);
    expect(state.joinOnOpen).not.toHaveBeenCalled();
  });

  it.each([
    { where: "in the project's folder", projects: [globalProject], moved: ["Global"] },
    { where: "where the draft is when the project isn't here", projects: [], moved: [] },
  ])("sends work that needs no code $where, setting nothing up", async ({ projects, moved }) => {
    reset();
    state.projects = projects;
    state.route.mockResolvedValue(answer("global", "Global", [], { needsCode: false }));
    await using _screen = await show();
    await send();
    await vi.waitFor(() => expect(sentCount()).toBe(1));
    expect(state.setUp).not.toHaveBeenCalled();
    expect(state.moved).toEqual(moved);
    expect(state.contexts).toEqual([
      {
        envMode: "local",
        workspaceExplicit: true,
        worktreePath: null,
        worktreeRepositories: null,
      },
    ]);
  });

  it("asks between the top two projects, then sets up the one picked unasked and sends", async () => {
    reset();
    state.route.mockResolvedValueOnce({
      ...answer("global", "Global", ["acme/claims"]),
      repos: [
        { repo: "acme/claims", owner: "global", matched: ["claim"] },
        { repo: "acme/alpha-core", owner: "alpha", matched: ["borders"] },
      ],
      confident: false,
      action: "choose-project",
      choices: [routed("global", "Global"), routed("alpha", "Alpha")],
    });
    state.route.mockResolvedValueOnce(answer("alpha", "Alpha", ["acme/alpha-core"]));
    const alphaProject: Project = {
      id: "p-alpha",
      environmentId: "env-1",
      title: "Alpha",
      workspaceRoot: "D:\\Projects\\Alpha",
      repositoryIdentity: null,
      trackedFolders: [{ path: "D:\\Projects\\Alpha\\alpha-core", name: "alpha-core" }],
    };
    let finishSetup = () => undefined as void;
    state.setUp.mockImplementation((_server, _repos, onStep) => {
      onStep("Cloning alpha-core (1 of 1)");
      return new Promise<void>((resolve) => {
        finishSetup = () => {
          state.projects = [globalProject, alphaProject];
          state.folderRepos.push({
            folder: "D:\\Projects\\Alpha\\alpha-core",
            name: "acme/alpha-core",
          });
          resolve();
        };
      });
    });
    await using _screen = await show();
    await send();
    await expect.element(page.getByText("This could go in Shared code or Alpha.")).toBeVisible();
    await shot("03-not-confident");
    await userEvent.click(page.getByRole("button", { name: "Alpha" }));
    expect(state.route).toHaveBeenLastCalledWith({ prompt: state.prompt, project: "alpha" });
    await expect.element(page.getByText("Cloning alpha-core (1 of 1)")).toBeVisible();
    await shot("05-setting-up");
    expect(sentCount()).toBe(0);
    finishSetup();
    await vi.waitFor(() => expect(sentCount()).toBe(1));
    expect(state.setUp).toHaveBeenCalledWith(
      expect.objectContaining({ slug: "alpha" }),
      ["acme/alpha-core"],
      expect.any(Function),
    );
    expect(state.moved).toEqual(["Alpha"]);
  });

  it("falls back to the app's project picker when the backend is down, then sends as before", async () => {
    reset();
    state.route.mockRejectedValue(
      new CodeitorisApiError({
        status: 0,
        code: null,
        detail: "Codeitoris could not reach this environment's server.",
      }),
    );
    await using _screen = await show();
    await send();
    await expect
      .element(
        page.getByText("Codeitoris can't reach the backend to find where this goes.", {
          exact: false,
        }),
      )
      .toBeVisible();
    await expect
      .element(page.getByRole("heading", { name: "What should we build in core-lib?" }))
      .toBeVisible();
    expect(sentCount()).toBe(0);
    await shot("06-backend-down");
    await send();
    await vi.waitFor(() => expect(sentCount()).toBe(1));
    expect(state.route).toHaveBeenCalledTimes(1);
    expect(state.moved).toEqual([]);
    expect(state.contexts).toEqual([]);
  });

  it("sends exactly once however often send is pressed while routing", async () => {
    reset();
    let reply = (_view: RouteView) => undefined as void;
    state.route.mockImplementation(() => new Promise((resolve) => (reply = resolve)));
    await using _screen = await show();
    await send();
    await expect.element(page.getByText("Finding where this goes")).toBeVisible();
    await shot("07-routing");
    await send();
    await send();
    reply(answer("global", "Global", ["acme/claims"]));
    await vi.waitFor(() => expect(sentCount()).toBe(1));
    expect(state.route).toHaveBeenCalledTimes(1);
    expect(state.moved).toEqual(["Global"]);
    // A retry of a placed draft goes straight through rather than routing it again.
    expect(routeBeforeSend(DRAFT)).toBeNull();
  });

  it("looks for tasks only inside the server the person picked", async () => {
    reset();
    state.route.mockResolvedValue(answer("global", "Global", ["acme/claims"]));
    await using _screen = await show();
    await userEvent.click(page.getByRole("button", { name: "Choose the server" }));
    await userEvent.click(page.getByRole("menuitemradio", { name: "Global" }));
    await expect.element(page.getByText("Looks for matching tasks in Global only.")).toBeVisible();
    await shot("08-server-picked");
    await send();
    await vi.waitFor(() => expect(sentCount()).toBe(1));
    expect(state.route).toHaveBeenCalledWith({ prompt: state.prompt, project: "global" });
  });

  it("says plainly what the person lacks and sends nothing where they may not work", async () => {
    reset();
    state.route.mockResolvedValue(
      answer("alpha", "Alpha", ["acme/alpha-core"], {
        action: "no-access",
        note: "You need develop on Alpha to start work there. Ask an Alpha admin.",
      }),
    );
    await using _screen = await show();
    await send();
    await expect
      .element(page.getByText("You need develop on Alpha to start work there. Ask an Alpha admin."))
      .toBeVisible();
    await shot("09-no-access");
    expect(sentCount()).toBe(0);
    expect(state.moved).toEqual([]);
    expect(state.contexts).toEqual([]);
    expect(page.getByText(state.prompt).query()).not.toBeNull();
  });

  /** Routes to Global with shops, which this machine lacks; `setUp` adds it when `lands`. */
  function needShops(lands = true) {
    state.route.mockResolvedValue(answer("global", "Global", ["acme/claims", "acme/shops"]));
    let finish = (_error?: Error) => undefined as void;
    state.setUp.mockImplementation((_server, _repos, onStep) => {
      onStep("Cloning shops (1 of 1)");
      return new Promise<void>((resolve, reject) => {
        finish = (error) => {
          if (error !== undefined) return reject(error);
          if (lands) {
            state.projects = [
              {
                ...globalProject,
                trackedFolders: [
                  ...globalProject.trackedFolders,
                  { path: "D:\\Projects\\Global\\shops", name: "shops" },
                ],
              },
            ];
            state.folderRepos.push({ folder: "D:\\Projects\\Global\\shops", name: "acme/shops" });
          }
          resolve();
        };
      });
    });
    return (error?: Error) => finish(error);
  }

  it("clones a missing repository unasked, sends when it lands, and the next prompt needs no setup", async () => {
    reset();
    const finish = needShops();
    {
      await using _screen = await show();
      await send();
      await expect.element(page.getByText("Cloning shops (1 of 1)")).toBeVisible();
      expect(page.getByRole("button", { name: "Try again" }).query()).toBeNull();
      expect(sentCount()).toBe(0);
      finish();
      await vi.waitFor(() => expect(sentCount()).toBe(1));
    }
    await using _again = await show();
    await send();
    await vi.waitFor(() => expect(sentCount()).toBe(1));
    expect(state.setUp).toHaveBeenCalledTimes(1);
    expect(state.contexts.at(-1)).toMatchObject({
      worktreeRepositories: ["D:\\Projects\\Global\\claims", "D:\\Projects\\Global\\shops"],
    });
  });

  it("shows a failed setup with Try again, which sends once setup works", async () => {
    reset();
    const finish = needShops();
    await using _screen = await show();
    await send();
    await expect.element(page.getByText("Cloning shops (1 of 1)")).toBeVisible();
    finish(new Error("Couldn't clone acme/shops: no access"));
    await expect
      .element(page.getByRole("alert"))
      .toHaveTextContent("Couldn't clone acme/shops: no access");
    expect(sentCount()).toBe(0);
    await userEvent.click(page.getByRole("button", { name: "Try again" }));
    await expect.element(page.getByText("Cloning shops (1 of 1)")).toBeVisible();
    finish();
    await vi.waitFor(() => expect(sentCount()).toBe(1));
    expect(state.setUp).toHaveBeenCalledTimes(2);
  });

  it("sends nothing when the person cancels a setup, even once it finishes", async () => {
    reset();
    const finish = needShops();
    await using _screen = await show();
    await send();
    await expect.element(page.getByText("Cloning shops (1 of 1)")).toBeVisible();
    await userEvent.click(page.getByRole("button", { name: "Cancel" }));
    await expect.element(page.getByText("Cloning shops (1 of 1)")).not.toBeInTheDocument();
    finish();
    await state.setUp.mock.results[0]?.value;
    // A send that ignored the cancel would set its routing phase within these turns.
    await Promise.resolve();
    await Promise.resolve();
    expect(sentCount()).toBe(0);
    expect(state.moved).toEqual([]);
    expect(useRoutingStore.getState().phases[DRAFT]).toBeUndefined();
  });

  it("stops instead of cloning again when setup finishes without the repository", async () => {
    reset();
    const finish = needShops(false);
    await using _screen = await show();
    await send();
    await expect.element(page.getByText("Cloning shops (1 of 1)")).toBeVisible();
    finish();
    await expect
      .element(
        page.getByText("Setup finished, but Global doesn't list every repository this needs yet.", {
          exact: false,
        }),
      )
      .toBeVisible();
    expect(state.setUp).toHaveBeenCalledTimes(1);
    expect(sentCount()).toBe(0);
  });

  it("keeps the prompt and sends nothing when the person cancels a choice", async () => {
    reset();
    state.route.mockResolvedValue(
      answer("global", "Global", ["acme/claims"], {
        action: "join-teammate",
        tasks: [claimsTask(false)],
        taskId: "task-1",
      }),
    );
    await using _screen = await show();
    await send();
    await userEvent.click(page.getByRole("button", { name: "Cancel" }));
    await expect.element(page.getByRole("button", { name: "Join" })).not.toBeInTheDocument();
    expect(sentCount()).toBe(0);
    expect(state.moved).toEqual([]);
  });
});
