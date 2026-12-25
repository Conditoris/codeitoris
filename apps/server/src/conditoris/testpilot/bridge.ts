// @effect-diagnostics extendsNativeError:off -- Refused marks a refusal the agent should read, thrown inside plain async code and caught in answerOf; it never reaches an Effect failure channel.
import {
  BridgeCallView,
  type BridgeRequest,
  type TestPilotStatus,
} from "@conditoris/client/testpilot";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import { callBackend, refusalOf, type SessionSource } from "./backend.ts";
import { routeRefusal } from "./instanceApi.ts";
import { parseRunOutput, LocalInstances, type InstanceOptions } from "./instances.ts";
import { launcherFailure, type LauncherResult } from "./launcher.ts";
import { type InstallLauncher, type RunLauncher, TestPilotSetup } from "./setup.ts";

const decodeCall = Schema.decodeUnknownOption(Schema.fromJsonString(BridgeCallView));

const ACCOUNT = /^[A-Za-z0-9_]{1,32}$/;
const INSTANCE = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const ADDRESS = /^[a-z0-9][a-z0-9.-]{0,252}(:\d{1,5})?$/;
const MAX_ALLOWED = 64;
// The backend refuses an answer whose value is over 2 MiB. A binary body grows by a third as base64.
const MAX_VALUE_CHARS = 2 * 1024 * 1024;
const MAX_REPLY_BYTES = 1536 * 1024;
const MAX_REMOTE_FRAME_BYTES = 1024 * 1024;
const MAX_REQUEST_BODY_CHARS = 64 * 1024;
const MAX_ERROR_CHARS = 1_000;
// The backend waits 30 seconds for an http call.
const HTTP_TIMEOUT_MS = 25_000;

type Answer =
  | { readonly ok: true; readonly value: unknown }
  | { readonly ok: false; readonly error: string };

class Refused extends Error {}

const refuse = (message: string): never => {
  throw new Refused(message);
};

function isTextual(contentType: string): boolean {
  const media = contentType.split(";", 1)[0]!.trim().toLowerCase();
  return media === "application/json" || media.endsWith("+json") || media.startsWith("text/");
}

/** The response body, or null when it is over `limit` bytes. */
async function readCapped(response: Response, limit: number): Promise<Uint8Array | null> {
  if (Number(response.headers.get("content-length") ?? "0") > limit) {
    await response.body?.cancel().catch(() => undefined);
    return null;
  }
  if (response.body === null) return new Uint8Array();
  const reader = response.body.getReader();
  const chunks: Array<Uint8Array> = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

export interface BridgeOptions {
  readonly session: SessionSource;
  readonly fetch: typeof fetch;
  readonly runLauncher: RunLauncher;
  readonly installLauncher: InstallLauncher;
  readonly platformSupported: boolean;
  readonly launcherFound: () => boolean;
  readonly logError: (message: string, cause: unknown) => void;
  readonly timing?: InstanceOptions["timing"];
}

/**
 * This machine's TestPilot bridge (plan 7.9). The backend sends a `testpilot` event on the board
 * stream; the bridge runs the launcher or calls the client's loopback API with its token, and
 * answers at `POST /v1/testpilot/bridge/{id}`. Tokens and ports stay here.
 */
export class TestPilotBridge {
  readonly setup: TestPilotSetup;
  readonly instances: LocalInstances;
  private readonly inFlight = new Set<string>();

  private readonly options: BridgeOptions;

  constructor(options: BridgeOptions) {
    this.options = options;
    this.setup = new TestPilotSetup(
      options.runLauncher,
      (accounts) => this.reportAccounts(accounts),
      options.installLauncher,
    );
    this.instances = new LocalInstances({
      fetch: options.fetch,
      changed: () => void this.reportInstances(),
      relayable: (account) => this.uuidOf(account) !== undefined,
      relay: (account, frame, state) => this.relay(account, frame, state),
      ...(options.timing === undefined ? {} : { timing: options.timing }),
    });
  }

  status(): TestPilotStatus {
    return {
      platformSupported: this.options.platformSupported,
      launcherFound: this.options.launcherFound(),
      launcherInstall: this.setup.launcherInstall,
      prism: this.setup.prism,
      signIn: this.setup.signIn,
      accounts: this.setup.accounts,
      instances: this.instances.list(),
    };
  }

  /** The board stream (re)opened: tell the backend what runs here, and look for Prism once. */
  async onBoardReady(): Promise<void> {
    await this.reportInstances();
    if (!this.options.platformSupported || !this.options.launcherFound()) return;
    if (this.setup.prism.state === "unknown") await this.setup.checkPrism();
    else if (this.setup.prism.state === "found") await this.setup.refreshAccounts();
  }

  /** Handles one `testpilot` event. A call sent again while it runs is ignored. */
  async onCall(data: string): Promise<void> {
    const call = decodeCall(data);
    if (Option.isNone(call) || this.inFlight.has(call.value.id)) return;
    const { id, request } = call.value;
    this.inFlight.add(id);
    try {
      const answer = await this.answerOf(request);
      const response = await callBackend(
        this.options.session,
        this.options.fetch,
        "POST",
        `/v1/testpilot/bridge/${encodeURIComponent(id)}`,
        answer,
      ).catch(() => null);
      await response?.body?.cancel().catch(() => undefined);
    } finally {
      this.inFlight.delete(id);
    }
  }

  close(): void {
    this.instances.close();
  }

  /** A teammate's client as the backend relays it, or the backend's status when it has no frame. */
  async remoteFrame(account: string): Promise<Uint8Array | number> {
    const response = await callBackend(
      this.options.session,
      this.options.fetch,
      "GET",
      `/v1/testpilot/live/${encodeURIComponent(account)}/frame`,
    ).catch(() => undefined);
    if (response === undefined) return 502;
    if (response === null) return 401;
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      return response.status;
    }
    return (await readCapped(response, MAX_REMOTE_FRAME_BYTES)) ?? 502;
  }

  private async answerOf(request: BridgeRequest): Promise<Answer> {
    try {
      const value = await this.perform(request);
      if ((JSON.stringify(value) ?? "").length > MAX_VALUE_CHARS) {
        return { ok: false, error: "The client's answer was over 2 MiB, the bridge's cap." };
      }
      return { ok: true, value };
    } catch (error) {
      if (!(error instanceof Refused)) {
        this.options.logError("The TestPilot bridge failed a call.", error);
      }
      const message =
        error instanceof Refused
          ? error.message
          : "The TestPilot bridge failed on this machine. Codeitoris's server log has the cause.";
      return { ok: false, error: message.slice(0, MAX_ERROR_CHARS) };
    }
  }

  private perform(request: BridgeRequest): Promise<unknown> {
    if (!INSTANCE.test(request.instance)) {
      refuse(
        "`instance` may use only a-z, 0-9, - and _, up to 64 characters, and starts with a letter or digit.",
      );
    }
    if (!this.options.platformSupported) {
      refuse("TestPilot runs only on Windows for now, and this machine is not Windows.");
    }
    switch (request.action) {
      case "launch":
        return this.launch(request);
      case "stop":
        return this.stop(request.instance);
      case "http":
        return this.http(request);
      default:
        return refuse(`The bridge does not know the action ${request.action}.`);
    }
  }

  private async launch(request: BridgeRequest): Promise<unknown> {
    const account = request.account ?? "";
    const server = request.server ?? "";
    const allow = request.allow ?? [];
    if (!ACCOUNT.test(account)) refuse("`account` must be a Minecraft profile name.");
    if (!ADDRESS.test(server)) {
      refuse("`server` must be a lowercase host or host:port that starts with a letter or digit.");
    }
    if (allow.length > MAX_ALLOWED || !allow.every((entry) => ADDRESS.test(entry))) {
      refuse("Each `allow` entry must be a lowercase host or host:port.");
    }
    if (!this.options.launcherFound()) {
      refuse(
        "The TestPilot launcher is not installed on this machine. Ask your user to set it up in Codeitoris's TestPilot tab.",
      );
    }
    const id = request.instance;
    const refusal = this.instances.launchRefusal(id, account);
    if (refusal !== null) refuse(refusal);

    this.instances.starting(id, account);
    const args = ["run", "--account", account, "--id", id, "--server", server];
    for (const entry of allow) args.push("--allow", entry);
    let result: LauncherResult | null;
    try {
      result = await this.options.runLauncher(args);
    } catch (error) {
      this.instances.failedToStart(id, "The launcher could not run.");
      throw error;
    }
    const output = result?.code === 0 ? parseRunOutput(result.stdout) : null;
    if (output === null) {
      const error =
        result === null
          ? "The TestPilot launcher is not installed."
          : result.code === 0
            ? "The launcher's output was not the JSON Codeitoris expects."
            : launcherFailure(result, "The launcher could not start the game.");
      this.instances.failedToStart(id, error);
      return refuse(error);
    }
    this.instances.running(id, output);
    return { id, pid: output.pid, started: output.started };
  }

  /**
   * The board stream sends a call only to the machine it names, and carries no machine id. An id this
   * bridge never started is not running here, so the launcher is not asked to stop it.
   */
  private async stop(id: string): Promise<unknown> {
    if (!this.instances.knows(id)) return { stopped: false };
    this.instances.markStopping(id);
    let result: LauncherResult | null;
    try {
      result = await this.options.runLauncher(["stop", id]);
    } catch (error) {
      this.instances.stopFailed(id, "The launcher could not run to stop the game.");
      throw error;
    }
    if (result === null) {
      this.instances.stopFailed(id, "The TestPilot launcher is not installed.");
      return refuse("The TestPilot launcher is not installed.");
    }
    const notRunning = result.stderr.some((line) => line.includes("is not running"));
    if (result.code === 0 || notRunning) {
      this.instances.forget(id);
      return { stopped: result.code === 0 };
    }
    const error = launcherFailure(result, `The launcher could not stop ${id}.`);
    this.instances.stopFailed(id, error);
    return refuse(error);
  }

  private async http(request: BridgeRequest): Promise<unknown> {
    const method = request.method ?? "";
    const path = request.path ?? "";
    const refusal = routeRefusal(method, path);
    if (refusal !== null) refuse(refusal);
    const body = method === "POST" ? JSON.stringify(request.body ?? {}) : undefined;
    if (body !== undefined && body.length > MAX_REQUEST_BODY_CHARS) {
      refuse("The request body is over 64 KiB.");
    }
    const response = await this.instances
      .request(request.instance, path, {
        method,
        ...(body === undefined ? {} : { body }),
        signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
      })
      ?.catch(() =>
        refuse(
          `Instance ${request.instance} did not answer within ${HTTP_TIMEOUT_MS / 1000} seconds, or it closed.`,
        ),
      );
    if (response === undefined || response === null) {
      return refuse(
        `Instance ${request.instance} is not running on this machine. Start it with testpilot_start.`,
      );
    }
    const contentType = response.headers.get("content-type") ?? "";
    const bytes = await readCapped(response, MAX_REPLY_BYTES);
    if (bytes === null) return refuse("The client's answer was over 1.5 MiB, the bridge's cap.");
    return isTextual(contentType)
      ? { status: response.status, contentType, text: new TextDecoder().decode(bytes) }
      : { status: response.status, contentType, base64: Buffer.from(bytes).toString("base64") };
  }

  private async reportInstances(): Promise<void> {
    const response = await callBackend(
      this.options.session,
      this.options.fetch,
      "PUT",
      "/v1/testpilot/instances",
      {
        running: this.instances.live(),
      },
    ).catch(() => null);
    await response?.body?.cancel().catch(() => undefined);
  }

  /** Reports the Microsoft accounts' names and UUIDs. Answers why the backend refused, or null. */
  private async reportAccounts(
    accounts: ReadonlyArray<{
      readonly name: string;
      readonly uuid: string;
      readonly microsoft: boolean;
    }>,
  ): Promise<string | null> {
    const response = await callBackend(
      this.options.session,
      this.options.fetch,
      "PUT",
      "/v1/testpilot/accounts",
      {
        accounts: accounts
          .filter((account) => account.microsoft)
          .map(({ name, uuid }) => ({ name, uuid, type: "MSA" })),
      },
    ).catch(() => undefined);
    if (response === undefined) return "Codeitoris could not reach the backend.";
    if (response === null) return "Sign in to the Conditoris backend first.";
    if (response.ok) {
      await response.body?.cancel().catch(() => undefined);
      return null;
    }
    return refusalOf(response);
  }

  private uuidOf(account: string): string | undefined {
    return this.setup.knownAccounts.find(
      (known) => known.microsoft && known.name.toLowerCase() === account.toLowerCase(),
    )?.uuid;
  }

  private async relay(
    account: string,
    frame: Uint8Array,
    state: Record<string, unknown> | null,
  ): Promise<boolean> {
    const uuid = this.uuidOf(account);
    if (uuid === undefined) return false;
    const response = await callBackend(
      this.options.session,
      this.options.fetch,
      "PUT",
      `/v1/testpilot/live/${encodeURIComponent(uuid)}`,
      { frame: Buffer.from(frame).toString("base64"), state },
    );
    if (response === null || !response.ok) {
      await response?.body?.cancel().catch(() => undefined);
      return false;
    }
    const body: unknown = await response.json().catch(() => null);
    return typeof body === "object" && body !== null && "watched" in body && body.watched === true;
  }
}
