import type { CodeitorisStatus } from "@conditoris/client/localApi";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

const status = vi.fn<(refresh?: boolean) => Promise<CodeitorisStatus>>();
vi.mock("./codeitorisApi", () => ({ codeitorisApi: { status } }));

const { useCodeitorisStatusStore } = await import("./codeitorisStatusStore");

const WAITING: CodeitorisStatus = {
  backendUrl: "https://backend.example.com",
  account: { state: "signed-out", endedReason: null },
  reachability: null,
  signIn: {
    phase: "waiting",
    authorizeUrl: "https://platform.example.com/oauth/authorize?state=s",
    expiresAt: "",
  },
};

describe("useCodeitorisStatusStore.refresh", () => {
  beforeEach(() => {
    status.mockReset();
    useCodeitorisStatusStore.setState({ status: null, loadError: null });
  });

  it("asks the server again on the next poll once the previous one has answered", async () => {
    const signedIn: CodeitorisStatus = {
      ...WAITING,
      account: { state: "signed-in", session: null },
      signIn: { phase: "idle" },
    };
    status.mockResolvedValueOnce(WAITING).mockResolvedValueOnce(signedIn);
    const { refresh } = useCodeitorisStatusStore.getState();

    await refresh({ force: true });
    expect(useCodeitorisStatusStore.getState().status?.signIn.phase).toBe("waiting");

    await refresh();
    expect(status).toHaveBeenCalledTimes(2);
    expect(useCodeitorisStatusStore.getState().status).toEqual(signedIn);
  });

  it("shows the server's timeout instead of waiting forever", async () => {
    const timedOut: CodeitorisStatus = {
      ...WAITING,
      signIn: {
        phase: "failed",
        reason: "browser-timeout",
        message: "The browser did not come back.",
      },
    };
    status.mockResolvedValueOnce(WAITING).mockResolvedValueOnce(timedOut);
    const { refresh } = useCodeitorisStatusStore.getState();

    await refresh();
    await refresh();
    expect(useCodeitorisStatusStore.getState().status?.signIn.phase).toBe("failed");
  });

  it("shares one request between pollers while it is in flight", async () => {
    let answer!: (value: CodeitorisStatus) => void;
    status.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    const { refresh } = useCodeitorisStatusStore.getState();

    const first = refresh();
    const second = refresh();
    answer(WAITING);
    await Promise.all([first, second]);
    expect(status).toHaveBeenCalledTimes(1);
  });
});
