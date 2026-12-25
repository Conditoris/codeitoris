// @effect-diagnostics nodeBuiltinImport:off globalTimers:off - a fake launcher script, a fake game client and a fake backend run as plain Node processes and servers.
import * as NodeFS from "node:fs";
import * as NodeHttp from "node:http";
import type * as NodeNet from "node:net";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeProcess from "node:process";

import { AuthOrchestrationReadScope, AuthSessionId } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { HttpRouter } from "effect/http";
import { afterEach, describe, expect, it } from "vite-plus/test";

import * as EnvironmentAuth from "../../auth/EnvironmentAuth.ts";
import { CodeitorisConnection } from "../CodeitorisConnection.ts";
import { TestPilotBridge } from "./bridge.ts";
import { locateLauncher, runLauncher } from "./launcher.ts";
import { installLauncher } from "./launcherInstall.ts";
import type { InstallLauncher, RunLauncher } from "./setup.ts";
import { routes } from "./routes.ts";
import { TestPilotService } from "./service.ts";

const UUID_A = "0f6f2b7e-1c2d-4e5f-8a9b-0c1d2e3f4a5b";
const UUID_B = "1a2b3c4d-5e6f-4a1b-9c2d-3e4f5a6b7c8d";
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 0xff, 0xd9]);

/**
 * Plays the `testpilot` command from its state file: Prism present or not, the accounts Prism
 * knows, what `login` adds, and whether the next install fails.
 */
const FAKE_LAUNCHER = String.raw`
const fs = require("node:fs");
const file = process.env.FAKE_STATE;
const state = JSON.parse(fs.readFileSync(file, "utf8"));
const save = () => fs.writeFileSync(file, JSON.stringify(state));
const args = process.argv.slice(2);
state.calls.push(args);
save();
const [command, sub] = args;
if (command === "prism" && sub === "status") {
  if (state.prism) console.log("Prism:     C:\\Tools\\prismlauncher.exe (path)\nData:      C:\\Data (TestPilot's own)");
  else console.log("Prism:     not found. testpilot run or testpilot prism install installs 12.0.0");
  console.log("Pinned:    12.0.0");
  process.exit(0);
}
if (command === "prism" && sub === "install") {
  console.error("Prism Launcher was not found. Installing 12.0.0.");
  console.error("Downloading Prism Launcher 12.0.0: 0% of 48.2 MB");
  console.error("Downloading Prism Launcher 12.0.0: 50% of 48.2 MB");
  // Holds the download at 50% long enough for the test to see it, or to cancel it.
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, state.installHangs ? 30000 : 300);
  if (state.failInstall) {
    state.failInstall = false;
    save();
    console.error("The download's sha256 does not match. Run testpilot prism install again.");
    process.exit(1);
  }
  state.prism = true;
  save();
  console.log("C:\\Tools\\prismlauncher.exe");
  process.exit(0);
}
if (command === "accounts") {
  console.log(JSON.stringify(state.accounts.map((a) => ({ ...a, accessToken: "secret-token" })), null, 2));
  process.exit(0);
}
if (command === "login") {
  if (state.loginFails) {
    console.error("Prism exited at once with code 3. Run prismlauncher.exe by hand to see why, or reinstall it.");
    process.exit(1);
  }
  if (state.loginHangs) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 30000);
  if (state.adds) state.accounts.push(state.adds);
  state.adds = null;
  save();
  process.exit(0);
}
if (command === "run") {
  const id = args[args.indexOf("--id") + 1];
  if (state.runFails) {
    console.error("Instance " + id + " did not answer within 600 seconds. Its log is in the instance folder.");
    process.exit(1);
  }
  console.error("Starting " + id + ". The first start downloads the game and can take a few minutes.");
  console.log(JSON.stringify({ id, account: args[args.indexOf("--account") + 1], port: state.port, token: "mod-token", pid: 4242, started: true }, null, 2));
  process.exit(0);
}
if (command === "stop") {
  if (state.stopFails) {
    console.error("Could not stop " + sub + ": access is denied.");
    process.exit(1);
  }
  if (state.stopped.includes(sub)) {
    console.error("Instance " + sub + " is not running.");
    process.exit(1);
  }
  state.stopped.push(sub);
  save();
  console.error("Stopped " + sub + ".");
  process.exit(0);
}
console.error("Unknown command");
process.exit(2);
`;

interface FakeState {
  prism: boolean;
  failInstall: boolean;
  loginFails: boolean;
  runFails: boolean;
  stopFails: boolean;
  installHangs: boolean;
  loginHangs: boolean;
  accounts: Array<{ name: string; uuid: string; type: string }>;
  adds: { name: string; uuid: string; type: string } | null;
  port: number;
  stopped: Array<string>;
  calls: Array<Array<string>>;
}

const cleanups: Array<() => Promise<void> | void> = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).toReversed()) await cleanup();
});

async function listen(handler: NodeHttp.RequestListener): Promise<number> {
  const server = NodeHttp.createServer(handler);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  cleanups.push(
    () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  );
  return (server.address() as NodeNet.AddressInfo).port;
}

function readBody(request: NodeHttp.IncomingMessage): Promise<string> {
  return new Promise((resolve) => {
    let body = "";
    request.on("data", (chunk: Buffer) => (body += chunk.toString("utf8")));
    request.on("end", () => resolve(body));
  });
}

/** A game client's API: token checked, `/events` held open until `crash()`. */
async function fakeClient() {
  const seen: Array<{ method: string; path: string; body: string }> = [];
  const events = new Set<NodeHttp.ServerResponse>();
  let down = false;
  let bigState = false;
  const port = await listen(async (request, response) => {
    const body = await readBody(request);
    if (down || request.headers.authorization !== "Bearer mod-token") {
      response.writeHead(down ? 503 : 403).end();
      return;
    }
    const path = request.url ?? "";
    seen.push({ method: request.method ?? "", path, body });
    if (path === "/events") {
      response.writeHead(200, { "content-type": "text/event-stream" });
      response.write(
        'event: connection\ndata: {"state":"playing","address":"dev.example.test"}\n\n',
      );
      events.add(response);
      return;
    }
    if (path.startsWith("/frame")) {
      response.writeHead(200, { "content-type": "image/jpeg" }).end(JPEG);
      return;
    }
    if (path === "/stream?fps=30&width=854") {
      response.writeHead(200, { "content-type": "multipart/x-mixed-replace; boundary=frame" });
      response.end(
        Buffer.concat([Buffer.from("--frame\r\nContent-Type: image/jpeg\r\n\r\n"), JPEG]),
      );
      return;
    }
    if (path === "/state") {
      const filler = bigState ? "x".repeat(70 * 1024) : "";
      response
        .writeHead(200, { "content-type": "application/json" })
        .end(JSON.stringify({ player: { x: 1, y: 64, z: -3 }, entities: filler }));
      return;
    }
    if (path === "/screenshot") {
      response
        .writeHead(200, { "content-type": "application/octet-stream" })
        .end(Buffer.alloc(2 * 1024 * 1024));
      return;
    }
    response
      .writeHead(200, { "content-type": "application/json" })
      .end(JSON.stringify({ ok: true, path, body }));
  });
  return {
    port,
    seen,
    setBigState: () => (bigState = true),
    crash: () => {
      down = true;
      for (const response of events) response.destroy();
      events.clear();
    },
  };
}

/** The backend's `/v1/testpilot` routes, recording what the machine sends. */
async function fakeBackend() {
  const received: Array<{ method: string; path: string; body: unknown }> = [];
  let watched = true;
  const port = await listen(async (request, response) => {
    const body = await readBody(request);
    const path = request.url ?? "";
    received.push({
      method: request.method ?? "",
      path,
      body: body === "" ? null : JSON.parse(body),
    });
    if (request.headers.authorization !== "Bearer backend-token") {
      response.writeHead(401).end();
    } else if (path.startsWith("/v1/testpilot/live/") && path.endsWith("/frame")) {
      response.writeHead(200, { "content-type": "image/jpeg" }).end(JPEG);
    } else if (path.startsWith("/v1/testpilot/live/")) {
      response
        .writeHead(200, { "content-type": "application/json" })
        .end(JSON.stringify({ watched }));
    } else if (path.startsWith("/v1/testpilot/bridge/")) {
      response.writeHead(204).end();
    } else {
      response.writeHead(200, { "content-type": "application/json" }).end("{}");
    }
  });
  return {
    baseUrl: new URL(`http://127.0.0.1:${port}/`),
    received,
    stopWatching: () => (watched = false),
    answers: () =>
      received
        .filter((entry) => entry.path.startsWith("/v1/testpilot/bridge/"))
        .map((entry) => ({
          id: entry.path.split("/").at(-1),
          ...(entry.body as { ok?: boolean; value?: unknown; error?: string }),
        })),
    reports: (path: string) =>
      received
        .filter((entry) => entry.method === "PUT" && entry.path === path)
        .map((entry) => entry.body),
  };
}

async function fixture(
  initial: Partial<FakeState> = {},
  wrapRun: (run: RunLauncher) => RunLauncher = (run) => run,
  install: InstallLauncher = async () => null,
) {
  const folder = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "testpilot-bridge-"));
  cleanups.push(() => NodeFS.rmSync(folder, { recursive: true, force: true }));
  const script = NodePath.join(folder, "testpilot.cjs");
  const stateFile = NodePath.join(folder, "state.json");
  NodeFS.writeFileSync(script, FAKE_LAUNCHER);
  const client = await fakeClient();
  const backend = await fakeBackend();
  const state: FakeState = {
    prism: true,
    failInstall: false,
    loginFails: false,
    runFails: false,
    stopFails: false,
    installHangs: false,
    loginHangs: false,
    accounts: [],
    adds: null,
    port: client.port,
    stopped: [],
    calls: [],
    ...initial,
  };
  NodeFS.writeFileSync(stateFile, JSON.stringify(state));
  const bridge = new TestPilotBridge({
    session: async () => ({ baseUrl: backend.baseUrl, token: "backend-token" }),
    fetch: globalThis.fetch,
    runLauncher: wrapRun((args, options = {}) =>
      runLauncher({ file: process.execPath, prefix: [script] }, args, {
        env: { ...NodeProcess.env, FAKE_STATE: stateFile },
        // oxlint-disable-next-line t3code/no-global-process-runtime -- the fake launcher runs outside any Effect runtime, on the test's own platform.
        platform: NodeOS.platform(),
        ...(options.onLine === undefined ? {} : { onLine: options.onLine }),
        ...(options.signal === undefined ? {} : { signal: options.signal }),
      }),
    ),
    installLauncher: install,
    platformSupported: true,
    launcherFound: () => true,
    logError: () => undefined,
    timing: { healthChecks: 2, retryMs: 20, watchedRelayMs: 20, unwatchedRelayMs: 20 },
  });
  cleanups.push(() => bridge.close());
  const launcherState = (): FakeState => JSON.parse(NodeFS.readFileSync(stateFile, "utf8"));
  const patch = (change: Partial<FakeState>) =>
    NodeFS.writeFileSync(stateFile, JSON.stringify({ ...launcherState(), ...change }));
  let calls = 0;
  const call = async (request: Record<string, unknown>) => {
    const id = `call-${++calls}`;
    await bridge.onCall(JSON.stringify({ id, request }));
    return backend.answers().find((answer) => answer.id === id);
  };
  return { bridge, backend, client, call, launcherState, patch };
}

const until = (check: () => boolean) => expect.poll(check, { timeout: 5_000 }).toBe(true);

const launch = (instance = "tp-1", account = "SampleAlex") => ({
  action: "launch",
  instance,
  account,
  server: "dev.example.test",
  allow: ["dev.example.test", "staging.example.test:25566"],
});

describe("TestPilot bridge calls", () => {
  it("launches through the launcher and answers without the port or token", async () => {
    const { call, backend, bridge, launcherState } = await fixture();
    const answer = await call(launch());
    expect(answer).toEqual({
      id: "call-1",
      ok: true,
      value: { id: "tp-1", pid: 4242, started: true },
    });
    expect(JSON.stringify(backend.received)).not.toContain("mod-token");
    expect(launcherState().calls.at(-1)).toEqual([
      "run",
      "--account",
      "SampleAlex",
      "--id",
      "tp-1",
      "--server",
      "dev.example.test",
      "--allow",
      "dev.example.test",
      "--allow",
      "staging.example.test:25566",
    ]);
    await until(() => backend.reports("/v1/testpilot/instances").length > 1);
    expect(backend.reports("/v1/testpilot/instances").at(-1)).toEqual({ running: ["tp-1"] });
    await until(() => bridge.status().instances[0]?.connection === "playing");
    expect(bridge.status().instances[0]).toMatchObject({
      phase: "running",
      address: "dev.example.test",
    });
  });

  it("refuses arguments the launcher must never see", async () => {
    const { call, launcherState } = await fixture();
    const answer = await call({ ...launch(), account: "x & calc" });
    expect(answer).toMatchObject({
      ok: false,
      error: "`account` must be a Minecraft profile name.",
    });
    expect(await call({ ...launch(), server: "dev.example.test/evil" })).toMatchObject({
      ok: false,
    });
    expect(await call({ ...launch(), instance: "../tp" })).toMatchObject({ ok: false });
    expect(await call({ ...launch(), instance: "-tp" })).toMatchObject({ ok: false });
    expect(await call({ ...launch(), server: "-dev.example.test" })).toMatchObject({ ok: false });
    expect(await call({ ...launch(), allow: ["--json"] })).toMatchObject({ ok: false });
    expect(launcherState().calls).toEqual([]);
  });

  it("never passes a value that starts with a dash to the launcher", async () => {
    const run = (args: ReadonlyArray<string>) =>
      runLauncher({ file: process.execPath, prefix: [] }, args, {
        env: {},
        // oxlint-disable-next-line t3code/no-global-process-runtime -- the refusal happens before anything runs.
        platform: NodeOS.platform(),
      });
    await expect(run(["stop", "-tp"])).rejects.toThrow("Refused");
    await expect(run(["stop", "--"])).rejects.toThrow("Refused");
    await expect(run(["run", "--id", "a b"])).rejects.toThrow("Refused");
  });

  it("keeps one live instance per account", async () => {
    const { call } = await fixture();
    await call(launch("tp-1"));
    const second = await call(launch("tp-2", "samplealex"));
    expect(second).toMatchObject({ ok: false });
    expect(second?.error).toContain("one account can be online once");
  });

  it("reports a failed start in the launcher's own words", async () => {
    const { call, bridge } = await fixture({ runFails: true });
    const answer = await call(launch());
    expect(answer).toMatchObject({
      ok: false,
      error: "Instance tp-1 did not answer within 600 seconds. Its log is in the instance folder.",
    });
    expect(bridge.status().instances[0]).toMatchObject({ phase: "crashed" });
  });

  it("marks a launch whose launcher cannot run as crashed, not starting", async () => {
    const { call, bridge, backend } = await fixture(
      {},
      (run) => (args, options) =>
        args[0] === "run" ? Promise.reject(new Error("spawn EACCES")) : run(args, options),
    );
    expect(await call(launch())).toMatchObject({ ok: false });
    expect(bridge.status().instances[0]).toMatchObject({
      phase: "crashed",
      error: "The launcher could not run.",
    });
    await until(
      () => JSON.stringify(backend.reports("/v1/testpilot/instances").at(-1)) === '{"running":[]}',
    );
    expect(bridge.instances.launchRefusal("tp-1", "SampleAlex")).toBeNull();
  });

  it("proxies an allowed route with the client's token", async () => {
    const { call, client } = await fixture();
    await call(launch());
    const answer = await call({
      action: "http",
      instance: "tp-1",
      method: "POST",
      path: "/chat",
      body: { message: "hello" },
    });
    expect(answer).toMatchObject({
      ok: true,
      value: { status: 200, contentType: "application/json" },
    });
    expect(client.seen.find((entry) => entry.path === "/chat")?.body).toBe('{"message":"hello"}');
  });

  it("refuses paths outside the allowlist before calling the client", async () => {
    const { call, client } = await fixture();
    await call(launch());
    const refused = [
      ["GET", "//state"],
      ["GET", "/./state"],
      ["GET", "/state/../health"],
      ["GET", "/state%2F..%2Fhealth"],
      ["GET", "/state?x=%2F"],
      ["GET", "/stream"],
      ["GET", "/frame"],
      ["GET", "/state\\..\\health"],
      ["GET", "http://example.test/state"],
      ["POST", "/state"],
      ["DELETE", "/chat"],
    ];
    for (const [method, path] of refused) {
      expect(await call({ action: "http", instance: "tp-1", method, path })).toMatchObject({
        ok: false,
      });
    }
    expect(
      client.seen.filter(
        (entry) => !["/events", "/state"].includes(entry.path) && !entry.path.startsWith("/frame"),
      ),
    ).toEqual([]);
    expect(
      await call({ action: "http", instance: "tp-1", method: "GET", path: "/texts?radius=16" }),
    ).toMatchObject({
      ok: true,
    });
  });

  it("fails an answer over the size cap", async () => {
    const { call } = await fixture();
    await call(launch());
    const answer = await call({
      action: "http",
      instance: "tp-1",
      method: "POST",
      path: "/screenshot",
    });
    expect(answer).toMatchObject({ ok: false });
    expect(answer?.error).toContain("cap");
  });

  it("marks a client that stops answering as crashed and tells the backend", async () => {
    const { call, client, bridge, backend } = await fixture();
    await call(launch());
    await until(() => bridge.status().instances[0]?.connection === "playing");
    client.crash();
    await until(() => bridge.status().instances[0]?.phase === "crashed");
    await until(
      () => JSON.stringify(backend.reports("/v1/testpilot/instances").at(-1)) === '{"running":[]}',
    );
  });

  it("stops an instance and forgets it", async () => {
    const { call, bridge } = await fixture();
    await call(launch());
    expect(await call({ action: "stop", instance: "tp-1" })).toMatchObject({
      ok: true,
      value: { stopped: true },
    });
    expect(bridge.status().instances).toEqual([]);
    expect(await call({ action: "stop", instance: "tp-1" })).toMatchObject({
      ok: true,
      value: { stopped: false },
    });
  });

  it("keeps an instance the launcher failed to stop, with the reason", async () => {
    const { call, bridge, patch } = await fixture();
    await call(launch());
    patch({ stopFails: true });
    expect(await call({ action: "stop", instance: "tp-1" })).toMatchObject({
      ok: false,
      error: "Could not stop tp-1: access is denied.",
    });
    expect(bridge.status().instances).toMatchObject([
      { id: "tp-1", phase: "running", error: "Could not stop tp-1: access is denied." },
    ]);
    expect(bridge.instances.live()).toEqual(["tp-1"]);
  });

  it("acts only on instances this machine started", async () => {
    const { call, launcherState } = await fixture();
    expect(await call({ action: "stop", instance: "tp-other" })).toMatchObject({
      ok: true,
      value: { stopped: false },
    });
    expect(
      await call({ action: "http", instance: "tp-other", method: "GET", path: "/state" }),
    ).toMatchObject({ ok: false });
    expect(launcherState().calls).toEqual([]);
  });

  it("relays frames and a capped state for remote viewers", async () => {
    const { call, bridge, backend, client } = await fixture({
      accounts: [{ name: "SampleAlex", uuid: UUID_A, type: "MSA" }],
    });
    await bridge.setup.refreshAccounts();
    client.setBigState();
    await call(launch());
    await until(() => backend.reports(`/v1/testpilot/live/${UUID_A}`).length > 0);
    const push = backend.reports(`/v1/testpilot/live/${UUID_A}`)[0] as {
      frame: string;
      state: Record<string, unknown>;
    };
    expect(Buffer.from(push.frame, "base64")).toEqual(JPEG);
    expect(push.state).toEqual({ player: { x: 1, y: 64, z: -3 } });
  });
});

describe("TestPilot first run", () => {
  it("installs Prism with progress, recovers from a failed download, then reports the accounts", async () => {
    const { bridge, backend } = await fixture({
      prism: false,
      failInstall: true,
      accounts: [
        { name: "SampleAlex", uuid: UUID_A, type: "MSA" },
        { name: "Offline_1", uuid: UUID_B, type: "Offline" },
      ],
    });
    await bridge.setup.checkPrism();
    expect(bridge.status().prism).toEqual({ state: "missing", pinned: "12.0.0" });

    const progress: Array<number | null> = [];
    const watching = setInterval(() => {
      const prism = bridge.status().prism;
      if (prism.state === "installing") progress.push(prism.percent);
    }, 1);
    cleanups.push(() => clearInterval(watching));
    await bridge.setup.installPrism();
    expect(progress).toContain(50);
    expect(bridge.status().prism).toEqual({
      state: "failed",
      message: "The download's sha256 does not match. Run testpilot prism install again.",
    });

    await bridge.setup.installPrism();
    expect(bridge.status().prism).toEqual({ state: "found", path: "C:\\Tools\\prismlauncher.exe" });
    expect(bridge.status().accounts).toMatchObject({ state: "loaded", reportError: null });
    expect(backend.reports("/v1/testpilot/accounts").at(-1)).toEqual({
      accounts: [{ name: "SampleAlex", uuid: UUID_A, type: "MSA" }],
    });
    expect(JSON.stringify(backend.received)).not.toContain("secret-token");
    expect(JSON.stringify(bridge.status())).not.toContain("secret-token");
  });

  it("installs the launcher and then a missing Prism from one click, and can retry", async () => {
    const outcomes = ["The GitHub CLI is signed out.", null];
    const { bridge } = await fixture({ prism: false }, undefined, async () => outcomes.shift()!);
    await bridge.setup.installLauncher();
    expect(bridge.status()).toMatchObject({
      launcherInstall: { state: "failed", message: "The GitHub CLI is signed out." },
      prism: { state: "unknown" },
    });

    await bridge.setup.installLauncher();
    expect(bridge.status()).toMatchObject({
      launcherInstall: { state: "idle" },
      prism: { state: "found" },
    });
  });

  it("keeps the installed launcher when a new download fails, and replaces it when it works", async () => {
    const home = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "testpilot-home-"));
    cleanups.push(() => NodeFS.rmSync(home, { recursive: true, force: true }));
    const env = { TESTPILOT_HOME: home, SystemRoot: "C:\\Windows" };
    const launcher = NodePath.join(home, "launcher", "bin", "testpilot.bat");
    NodeFS.mkdirSync(NodePath.dirname(launcher), { recursive: true });
    NodeFS.writeFileSync(launcher, "old");
    const { signal } = new AbortController();

    const refused = await installLauncher(env, signal, () =>
      Promise.reject(Object.assign(new Error("exit 1"), { stderr: "release not found" })),
    );
    expect(refused).toContain("found no TestPilot release");
    expect(NodeFS.readFileSync(launcher, "utf8")).toBe("old");

    const installed = await installLauncher(env, signal, async (file, args) => {
      if (file === "gh") return;
      const bin = NodePath.join(args.at(-1)!, "testpilot", "bin");
      NodeFS.mkdirSync(bin, { recursive: true });
      NodeFS.writeFileSync(NodePath.join(bin, "testpilot.bat"), "new");
    });
    expect(installed).toBeNull();
    expect(NodeFS.readFileSync(launcher, "utf8")).toBe("new");
    expect(NodeFS.readdirSync(home)).toEqual(["launcher"]);
    expect(locateLauncher(env, "win32")).toBe(launcher);
  });

  it("tells a finished sign-in from a cancelled one", async () => {
    const { bridge, patch } = await fixture();
    await bridge.setup.startSignIn();
    expect(bridge.status().signIn).toEqual({ state: "cancelled" });
    expect(bridge.status().accounts).toEqual({ state: "loaded", accounts: [], reportError: null });

    patch({ adds: { name: "SampleAlex", uuid: UUID_A, type: "MSA" } });
    await bridge.setup.startSignIn();
    expect(bridge.status().signIn).toEqual({ state: "added", names: ["SampleAlex"] });
  });

  it("stops a download or a sign-in when asked, and either can start again", async () => {
    const { bridge, patch } = await fixture({ prism: false, installHangs: true, loginHangs: true });
    const installing = bridge.setup.installPrism();
    await until(() => {
      const prism = bridge.status().prism;
      return prism.state === "installing" && prism.percent === 50;
    });
    expect(bridge.setup.cancel("install")).toBe(true);
    await installing;
    expect(bridge.status().prism).toEqual({
      state: "failed",
      message: "You stopped the download.",
    });

    patch({ installHangs: false });
    await bridge.setup.installPrism();
    expect(bridge.status().prism).toMatchObject({ state: "found" });

    const signingIn = bridge.setup.startSignIn();
    await until(() => bridge.status().signIn.state === "open");
    expect(bridge.setup.cancel("sign-in")).toBe(true);
    await signingIn;
    expect(bridge.status().signIn).toEqual({ state: "cancelled" });
    expect(bridge.setup.cancel("sign-in")).toBe(false);
  });

  it("says what to do when Prism will not start", async () => {
    const { bridge } = await fixture({ loginFails: true });
    await bridge.setup.startSignIn();
    expect(bridge.status().signIn).toEqual({
      state: "failed",
      message:
        "Prism exited at once with code 3. Run prismlauncher.exe by hand to see why, or reinstall it.",
    });
  });
});

describe("TestPilot video", () => {
  it("opens a running client's stream and fetches a teammate's frame from the backend", async () => {
    const { call, bridge } = await fixture();
    expect(await bridge.instances.openStream("tp-1", 30, 854)).toBeNull();
    await call(launch());
    const opened = await bridge.instances.openStream("tp-1", 30, 854);
    expect(opened?.response.headers.get("content-type")).toContain("multipart/x-mixed-replace");
    opened?.close();
    expect(Buffer.from((await bridge.remoteFrame(UUID_A)) as Uint8Array)).toEqual(JPEG);
  });
});

describe("TestPilot routes", () => {
  function serve(bridge: TestPilotBridge) {
    const session = {
      sessionId: AuthSessionId.make("test"),
      subject: "test",
      method: "bearer-access-token" as const,
      scopes: [AuthOrchestrationReadScope],
    };
    const { handler, dispose } = HttpRouter.toWebHandler(
      routes.pipe(
        Layer.provideMerge(Layer.succeed(TestPilotService, { bridge })),
        Layer.provideMerge(Layer.mock(CodeitorisConnection)({})),
        Layer.provideMerge(
          Layer.mock(EnvironmentAuth.EnvironmentAuth)({
            authenticateHttpRequest: (request) =>
              request.headers.authorization === undefined
                ? Effect.fail(new EnvironmentAuth.ServerAuthMissingCredentialError())
                : Effect.succeed(session),
          }),
        ),
      ),
      { disableLogger: true },
    );
    cleanups.push(dispose);
    return handler;
  }
  const get = (path: string, authorized = true) =>
    new Request(`http://t3.test/api/conditoris/testpilot${path}`, {
      headers: authorized ? { authorization: "Bearer local" } : {},
    });

  it("serves the stream only to an authenticated page, with the client's token added here", async () => {
    const { call, bridge, client } = await fixture();
    await call(launch());
    const handler = serve(bridge);
    expect((await handler(get("/stream?instance=tp-1", false))).status).toBe(401);
    const response = await handler(get("/stream?instance=tp-1&fps=99&width=854"));
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("multipart/x-mixed-replace");
    expect(Buffer.from(await response.arrayBuffer()).subarray(-JPEG.length)).toEqual(JPEG);
    expect(client.seen.some((entry) => entry.path === "/stream?fps=30&width=854")).toBe(true);
    expect((await handler(get("/stream?instance=tp-9"))).status).toBe(404);
  });

  it("serves video to a cookie session only from its own origin", async () => {
    const { call, bridge } = await fixture();
    await call(launch());
    const handler = serve(bridge);
    // The session cookie stands in as an authorization the fake auth accepts but that is no bearer.
    const fromSite = (site: string | null) =>
      new Request("http://t3.test/api/conditoris/testpilot/frame?instance=tp-1", {
        headers: {
          authorization: "Session cookie",
          ...(site === null ? {} : { "sec-fetch-site": site }),
        },
      });
    expect((await handler(fromSite("cross-site"))).status).toBe(403);
    expect((await handler(fromSite("same-site"))).status).toBe(403);
    expect((await handler(fromSite(null))).status).toBe(403);
    expect((await handler(fromSite("same-origin"))).status).toBe(200);
    expect((await handler(fromSite("none"))).status).toBe(200);
    expect((await handler(get("/frame?instance=tp-1"))).status).toBe(200);
  });

  it("reports the first-run steps", async () => {
    const { bridge } = await fixture();
    const response = await serve(bridge)(get("/status"));
    expect(await response.json()).toMatchObject({
      platformSupported: true,
      prism: { state: "unknown" },
    });
  });
});
