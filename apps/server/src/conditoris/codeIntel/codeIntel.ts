// @effect-diagnostics nodeBuiltinImport:off -- the tiers below run as plain async code; see grammars.ts.
import * as NodeChildProcess from "node:child_process";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import * as NodeURL from "node:url";

import {
  type CodeIntelRequest,
  CodeIntelSettings,
  type CodeIntelStatus,
  type CodeLocation,
  DEFAULT_CODE_INTEL_SETTINGS,
  type HoverAnswer,
  type LocationsAnswer,
} from "@conditoris/client/codeIntel";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import * as ServerConfig from "../../config.ts";
import { createParsers, GrammarUnavailableError } from "./grammars.ts";
import {
  kotlinServerExecutable,
  LanguageServerPool,
  languageServersHome,
  missingServerMessage,
  NotReadyError,
} from "./languageServers.ts";
import { createServerRegistry } from "./serverRegistry.ts";
import { createSymbolIndex, gitEnv, grammarOf, type Tier1Definition } from "./symbolIndex.ts";

const SETTINGS_FILE = "codeitoris-code-intel.json";
const MAX_SOURCE_BYTES = 4 * 1024 * 1024;
const MAX_LOCATIONS = 300;

const decodeSettings = Schema.decodeUnknownOption(Schema.fromJsonString(CodeIntelSettings));

interface LspPosition {
  readonly line: number;
  readonly character: number;
}
interface LspRange {
  readonly start: LspPosition;
}
interface LspLocation {
  readonly uri?: string;
  readonly range?: LspRange;
  readonly targetUri?: string;
  readonly targetSelectionRange?: LspRange;
}

const APPROXIMATE_BY_NAME = "Found by name, without a language server.";
const OUTSIDE_FOLDER = "That file is outside the session's folder.";

/** The repository a file is in, so each repository gets one language server. */
function repositoryRoot(directory: string, env: NodeJS.ProcessEnv): Promise<string | null> {
  return new Promise((done) => {
    NodeChildProcess.execFile(
      "git",
      ["rev-parse", "--show-toplevel"],
      {
        cwd: directory,
        env,
        windowsHide: true,
      },
      (error, stdout) => done(error === null ? NodePath.resolve(stdout.trim()) : null),
    );
  });
}

const insideFolder = (folder: string, file: string) => {
  const between = NodePath.relative(folder, file);
  return between !== "" && !between.startsWith("..") && !NodePath.isAbsolute(between);
};

const toFolderPath = (folder: string, file: string) =>
  NodePath.relative(folder, file).split(NodePath.sep).join("/");

const lineOf = (text: string, line: number) => text.split("\n")[line - 1]?.replace(/\r$/, "") ?? "";

/** A file's real path when it is inside the folder's real path, or null. Links are resolved first. */
async function realInside(realFolder: string, file: string): Promise<string | null> {
  const real = await NodeFSP.realpath(file).catch(() => null);
  return real !== null && insideFolder(realFolder, real) ? real : null;
}

/**
 * Where a language server placed something, as the page shows it. A file outside the session's
 * folder, a link out of it included, is dropped unread. A place inside a library jar keeps only
 * the file's name, since there is nothing on disk to read.
 */
export async function toLocation(
  realFolder: string,
  location: LspLocation,
): Promise<CodeLocation | null> {
  const uri = location.targetUri ?? location.uri;
  const range = location.targetSelectionRange ?? location.range;
  if (uri === undefined || range === undefined) return null;
  const line = range.start.line + 1;
  const column = range.start.character + 1;
  if (!uri.startsWith("file:")) {
    const name = decodeURIComponent(uri.split(/[!/]/).filter(Boolean).at(-1) ?? uri);
    return { path: null, line, column, preview: "", outside: name, kind: null };
  }
  const file = await realInside(realFolder, NodeURL.fileURLToPath(uri));
  if (file === null) return null;
  const text = await NodeFSP.readFile(file, "utf8").catch(() => "");
  const preview = lineOf(text, line).trim();
  return { path: toFolderPath(realFolder, file), line, column, preview, outside: null, kind: null };
}

const asLocations = (result: unknown): ReadonlyArray<LspLocation> =>
  result === null || result === undefined
    ? []
    : Array.isArray(result)
      ? (result as ReadonlyArray<LspLocation>)
      : [result as LspLocation];

function hoverMarkdown(result: unknown): string | null {
  if (result === null || typeof result !== "object") return null;
  const contents = (result as { contents?: unknown }).contents;
  const part = (value: unknown): string => {
    if (typeof value === "string") return value;
    if (value !== null && typeof value === "object") {
      const { language, value: text } = value as { language?: string; value?: string };
      if (text === undefined) return "";
      return language === undefined ? text : `\`\`\`${language}\n${text}\n\`\`\``;
    }
    return "";
  };
  const markdown = Array.isArray(contents) ? contents.map(part).join("\n\n") : part(contents);
  return markdown.trim() === "" ? null : markdown;
}

const tier1Location = (definition: Tier1Definition): CodeLocation => ({
  path: definition.path,
  line: definition.line,
  column: definition.column,
  preview: definition.signature.split("\n")[0]!.trim(),
  outside: null,
  kind:
    definition.container === null
      ? definition.kind
      : `${definition.kind} in ${definition.container}`,
});

function tier1Hover(found: ReadonlyArray<Tier1Definition>): string | null {
  const first = found[0];
  if (first === undefined) return null;
  const language = grammarOf(first.path) ?? "";
  const others = found.length > 1 ? ` One of ${found.length} declarations with this name.` : "";
  return `\`\`\`${language}\n${first.signature}\n\`\`\`\n\n${first.path}, line ${first.line}.${others}`;
}

export function createCodeIntel(options: {
  readonly stateDir: string;
  readonly languageServersHome?: string;
  readonly platform: NodeJS.Platform;
  readonly arch: NodeJS.Architecture;
  readonly env: NodeJS.ProcessEnv;
}) {
  const env = gitEnv(options.platform);
  const settingsPath = NodePath.join(options.stateDir, SETTINGS_FILE);
  let settings: CodeIntelSettings = DEFAULT_CODE_INTEL_SETTINGS;
  const index = createSymbolIndex(
    createParsers(NodePath.join(options.stateDir, "code-intel", "grammars")),
    options.platform,
  );
  const executable = () => kotlinServerExecutable(options.platform, options.languageServersHome);
  const pool = new LanguageServerPool({
    executable,
    systemDir: NodePath.join(options.stateDir, "code-intel", "language-servers"),
    settings: () => settings,
    platform: options.platform,
    arch: options.arch,
    env: options.env,
    registry: createServerRegistry(
      NodePath.join(options.languageServersHome ?? languageServersHome(), "running"),
      options.platform,
    ),
  });

  const loadSettings = async () => {
    const stored = await NodeFSP.readFile(settingsPath, "utf8").catch(() => null);
    const decoded = stored === null ? Option.none() : decodeSettings(stored);
    if (Option.isSome(decoded)) settings = decoded.value;
  };

  const saveSettings = async (next: CodeIntelSettings) => {
    settings = next;
    pool.enforceLimit();
    await NodeFSP.mkdir(NodePath.dirname(settingsPath), { recursive: true });
    const partial = `${settingsPath}.${process.pid}.partial`;
    await NodeFSP.writeFile(partial, `${JSON.stringify(next)}\n`);
    await NodeFSP.rename(partial, settingsPath);
  };

  /**
   * The file asked about, read from disk, with its repository and the folder's real path; null
   * when its real path is outside the folder's. Real paths also keep the server's URIs stable,
   * since a drive or folder typed in another case is another file to it.
   */
  const target = async (request: CodeIntelRequest) => {
    const realFolder = await NodeFSP.realpath(request.folder).catch(() => null);
    if (realFolder === null) return null;
    const file = await realInside(
      realFolder,
      NodePath.resolve(request.folder, request.position.path),
    );
    if (file === null) return null;
    const text = await NodeFSP.readFile(file, "utf8").catch(() => null);
    if (text === null || text.length > MAX_SOURCE_BYTES) {
      return { realFolder, file, text: null, root: null };
    }
    return { realFolder, file, text, root: await repositoryRoot(NodePath.dirname(file), env) };
  };

  /** Why tier 2 will not answer for this file, or null when it may. */
  const tier2Refusal = (file: string, root: string | null): string | null => {
    if (grammarOf(file) === null) return "Code intelligence covers Kotlin and Java files.";
    if (root === null)
      return "This file is not in a Git repository, so no language server opens it.";
    if (settings.maxServers === 0) return "Your limit allows no language servers.";
    if (executable() === null) return missingServerMessage(options.languageServersHome);
    return null;
  };

  /** Asks the language server, or returns why it could not answer. */
  const askServer = async <A>(
    request: CodeIntelRequest,
    run: (root: string, file: string, text: string) => Promise<A>,
  ): Promise<
    | { readonly answer: A; readonly realFolder: string }
    | { readonly reason: string; readonly outside?: true }
  > => {
    const found = await target(request);
    if (found === null) return { reason: OUTSIDE_FOLDER, outside: true };
    if (found.text === null) return { reason: "Codeitoris could not read that file." };
    const refusal = tier2Refusal(found.file, found.root);
    if (refusal !== null) return { reason: refusal };
    try {
      return {
        answer: await run(found.root!, found.file, found.text),
        realFolder: found.realFolder,
      };
    } catch (error) {
      if (error instanceof NotReadyError) return { reason: error.message };
      return {
        reason: `The language server did not answer: ${error instanceof Error ? error.message : String(error)}`,
      };
    }
  };

  const position = (request: CodeIntelRequest) => ({
    line: request.position.line - 1,
    character: request.position.column - 1,
  });

  const outside = (): LocationsAnswer => ({
    tier: "approximate",
    locations: [],
    reason: OUTSIDE_FOLDER,
    truncated: false,
  });

  const tier1Failure = (error: unknown) =>
    error instanceof GrammarUnavailableError
      ? error.message
      : `Codeitoris could not search the folder: ${error instanceof Error ? error.message : String(error)}`;

  const definition = async (request: CodeIntelRequest): Promise<LocationsAnswer> => {
    const asked = await askServer(request, (root, file, text) =>
      pool.definition(root, file, text, position(request)),
    );
    if ("outside" in asked) return outside();
    if ("answer" in asked) {
      const locations = await Promise.all(
        asLocations(asked.answer).map((location) => toLocation(asked.realFolder, location)),
      );
      const found = locations.filter((location) => location !== null);
      if (found.length > 0)
        return { tier: "exact", locations: found, reason: null, truncated: false };
    }
    const reason =
      "reason" in asked ? asked.reason : "The language server found no declaration here.";
    try {
      const tier1 = await index.definitions(request.folder, request.word, request.position.path);
      return {
        tier: "approximate",
        locations: tier1.found.slice(0, MAX_LOCATIONS).map(tier1Location),
        reason: `${APPROXIMATE_BY_NAME} ${reason}`,
        truncated: tier1.truncated || tier1.found.length > MAX_LOCATIONS,
      };
    } catch (error) {
      return { tier: "approximate", locations: [], reason: tier1Failure(error), truncated: false };
    }
  };

  const hover = async (request: CodeIntelRequest): Promise<HoverAnswer> => {
    const asked = await askServer(request, (root, file, text) =>
      pool.hover(root, file, text, position(request)),
    );
    if ("outside" in asked) return { tier: "approximate", markdown: null, reason: asked.reason };
    if ("answer" in asked) {
      const markdown = hoverMarkdown(asked.answer);
      if (markdown !== null) return { tier: "exact", markdown, reason: null };
    }
    const reason =
      "reason" in asked ? asked.reason : "The language server had nothing to show here.";
    try {
      const tier1 = await index.definitions(request.folder, request.word, request.position.path);
      return {
        tier: "approximate",
        markdown: tier1Hover(tier1.found),
        reason: `${APPROXIMATE_BY_NAME} ${reason}`,
      };
    } catch (error) {
      return { tier: "approximate", markdown: null, reason: tier1Failure(error) };
    }
  };

  const references = async (request: CodeIntelRequest): Promise<LocationsAnswer> => {
    const asked = await askServer(request, (root, file, text) =>
      pool.references(root, file, text, position(request)),
    );
    if ("outside" in asked) return outside();
    if ("answer" in asked) {
      const all = asLocations(asked.answer);
      const locations = await Promise.all(
        all.slice(0, MAX_LOCATIONS).map((location) => toLocation(asked.realFolder, location)),
      );
      return {
        tier: "exact",
        locations: locations.filter((location) => location !== null),
        reason: null,
        truncated: all.length > MAX_LOCATIONS,
      };
    }
    try {
      const tier1 = await index.references(request.folder, request.word);
      return {
        tier: "approximate",
        locations: tier1.found,
        reason: `Every place the word appears, found without a language server. ${asked.reason}`,
        truncated: tier1.truncated,
      };
    } catch (error) {
      return { tier: "approximate", locations: [], reason: tier1Failure(error), truncated: false };
    }
  };

  const status = (): CodeIntelStatus => ({
    settings,
    missing: executable() === null ? missingServerMessage(options.languageServersHome) : null,
    servers: pool.views(),
  });

  return {
    loadSettings,
    saveSettings,
    definition,
    hover,
    references,
    status,
    stopServer: (root: string) => pool.stop(root),
    stopAll: () => pool.stopAll(),
  };
}

export type CodeIntel = ReturnType<typeof createCodeIntel>;

export class CodeIntelService extends Context.Service<
  CodeIntelService,
  { readonly codeIntel: CodeIntel | null }
>()("t3/conditoris/codeIntel/codeIntel/CodeIntelService") {}

/** None where the server has no state folder, as in some tests. Teardown stops every server. */
export const codeIntelLayer = Layer.effect(
  CodeIntelService,
  Effect.gen(function* () {
    const config = yield* Effect.serviceOption(ServerConfig.ServerConfig);
    if (Option.isNone(config)) return CodeIntelService.of({ codeIntel: null });
    const codeIntel = createCodeIntel({
      stateDir: config.value.stateDir,
      platform: yield* HostProcess.Platform,
      arch: yield* HostProcess.Architecture,
      env: yield* HostProcess.Environment,
    });
    yield* Effect.promise(codeIntel.loadSettings);
    yield* Effect.addFinalizer(() => Effect.promise(codeIntel.stopAll));
    return CodeIntelService.of({ codeIntel });
  }),
);
