import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts";
import { describe, expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import "../../index.css";
import { act, render } from "../../../test/render";
import Sidebar from "~/components/Sidebar";
import { SidebarProvider } from "~/components/ui/sidebar";
import { useHandleNewThread } from "~/hooks/useHandleNewThread";
import { useThreadRouteTarget } from "~/hooks/useThreadRouteTarget";
import { useProjects, useQuietThreadShells } from "~/state/entities";
import { makeThreadFixture } from "~/test-fixtures";
import type { Project } from "~/types";

vi.mock("~/state/entities", { spy: true });
vi.mock("~/hooks/useHandleNewThread", { spy: true });
vi.mock("~/hooks/useThreadRouteTarget", { spy: true });
vi.mock("~/components/sidebar/SidebarChrome", () => ({
  SidebarChromeHeader: () => null,
  SidebarChromeFooter: () => null,
}));

const environmentId = EnvironmentId.make("local");
const projectId = ProjectId.make("active");
const project: Project = {
  id: projectId,
  environmentId,
  title: "active",
  workspaceRoot: "/projects/active",
  repositoryIdentity: null,
  defaultModelSelection: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  scripts: [],
};
const thread = (index: number) =>
  makeThreadFixture({
    environmentId,
    id: ThreadId.make(`thread-${index}`),
    projectId,
    title: `Thread ${index}`,
  });

// The test router has only a root route, so "/ide" is only a location here.
describe("sidebar on the IDE page", () => {
  it("marks the thread the IDE page shows and opens a picked one there", async () => {
    const threads = [thread(0), thread(1)];
    vi.mocked(useProjects).mockReturnValue([project]);
    vi.mocked(useQuietThreadShells).mockReturnValue(threads);
    vi.mocked(useThreadRouteTarget).mockReturnValue(null);
    vi.mocked(useHandleNewThread).mockReturnValue({
      activeDraftThread: null,
      activeThread: null,
      defaultProjectRef: { environmentId, projectId },
      defaultProjectFallbackReady: true,
      handleNewThread: vi.fn().mockResolvedValue(null),
      routeDraftId: null,
      routeThreadRef: null,
    });
    await using screen = await render(
      <SidebarProvider>
        <Sidebar routeReveal={{ observedKey: null, pendingKey: null }} />
      </SidebarProvider>,
      { router: "/ide?env=local&thread=thread-0" },
    );
    const navigate = vi.spyOn(screen.router!, "navigate").mockResolvedValue(undefined);
    const rowKey = scopedThreadKey(scopeThreadRef(environmentId, threads[0]!.id));
    const openRow = screen.container.querySelector(`[data-sidebar-row="${rowKey}"]`)!;
    await expect.element(page.elementLocator(openRow)).toHaveAttribute("aria-current", "page");

    await act(() => {
      screen
        .getByText("Thread 1")
        .first()
        .element()
        .dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    });

    expect(navigate).toHaveBeenCalledWith(
      expect.objectContaining({ to: "/ide", search: { env: "local", thread: "thread-1" } }),
    );
  });
});
