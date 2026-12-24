// @effect-diagnostics nodeBuiltinImport:off - realpath.native has no Effect FileSystem equivalent.
import * as NodeFS from "node:fs";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";

import * as Effect from "effect/Effect";

/**
 * Starting a process on Windows takes from tens of milliseconds to seconds on a busy machine, and
 * setting up a session asks git dozens of questions that a few small files answer: where the
 * repository is, what is checked out, whether a branch exists. This answers those from disk.
 */

export interface GitQuery {
  readonly cwd: string;
  readonly args: ReadonlyArray<string>;
  readonly env?: NodeJS.ProcessEnv | undefined;
}

interface GitOutcome {
  readonly exitCode: number;
  readonly stdout: string;
}

export interface DiskAnswer extends GitOutcome {
  readonly stderr: string;
  readonly commonDir: string;
  /** The question without its branch names. Git formats every answer to one form the same way. */
  readonly form: string;
}

interface Layout {
  readonly cwd: string;
  readonly root: string;
  readonly gitDir: string;
  readonly commonDir: string;
  readonly linked: boolean;
  /** The repository's settings, or null when the worktree also has settings of its own. */
  readonly config: string | null;
}

const OBJECT_ID = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/;
const BRANCH_REF =
  /^refs\/(?:heads|remotes)\/(?!.*(?:\.\.|\/\/|\/\.|\.lock(?:\/|$)))[\w][\w./-]*\w$/;
const REPOSITORY_ENV =
  /^GIT_(?:DIR|WORK_TREE|COMMON_DIR|INDEX_FILE|NAMESPACE|CEILING_DIRECTORIES|CONFIG.*)$/i;
// Settings that move the work tree or store refs in another format. Includes can hold either.
const UNUSUAL_CONFIG =
  /^\s*(?:worktree|refstorage)\s*=|^\s*bare\s*=\s*(?:true|yes|on|1)|^\s*\[include/im;
const GIT_PATHS: ReadonlySet<string> = new Set(["index", "HEAD", "MERGE_HEAD"]);
const NOT_THERE: ReadonlySet<string> = new Set(["ENOENT", "ENOTDIR", "EISDIR"]);

const readIfThere = (file: string) =>
  NodeFSP.readFile(file, "utf8").catch((error: NodeJS.ErrnoException) => {
    if (error.code !== undefined && NOT_THERE.has(error.code)) return null;
    throw error;
  });

const realPath = (target: string) =>
  new Promise<string>((resolve, reject) =>
    NodeFS.realpath.native(target, (error, real) => (error ? reject(error) : resolve(real))),
  );

const gitSlashes = (target: string) =>
  NodePath.sep === "\\" ? target.replaceAll("\\", "/") : target;

async function readLayout(cwd: string): Promise<Layout | null> {
  const resolved = NodePath.resolve(cwd);
  const real = await realPath(resolved);
  // Through a link, a short name or a share, git's own spelling of the path is hard to predict.
  if (real.toLowerCase() !== resolved.toLowerCase() || real.startsWith("\\\\")) return null;
  for (let root = real; ; root = NodePath.dirname(root)) {
    // A bare repository, or a folder inside a .git.
    if ((await readIfThere(NodePath.join(root, "HEAD"))) !== null) return null;
    const dotGit = NodePath.join(root, ".git");
    const kind = await NodeFSP.stat(dotGit).catch(() => null);
    if (kind === null) {
      if (NodePath.dirname(root) === root) return null;
      continue;
    }
    let gitDir = dotGit;
    if (!kind.isDirectory()) {
      const pointer = /^gitdir: (.+?)[\r\n]*$/.exec(await NodeFSP.readFile(dotGit, "utf8"))?.[1];
      if (pointer === undefined) return null;
      gitDir = NodePath.resolve(root, pointer);
    }
    const shared = (await readIfThere(NodePath.join(gitDir, "commondir")))?.trim();
    const commonDir = shared === undefined ? gitDir : NodePath.resolve(gitDir, shared);
    const config = await readIfThere(NodePath.join(commonDir, "config"));
    const own = await readIfThere(NodePath.join(gitDir, "config.worktree"));
    if (config === null || UNUSUAL_CONFIG.test(config) || UNUSUAL_CONFIG.test(own ?? "")) {
      return null;
    }
    return {
      cwd: real,
      root,
      gitDir,
      commonDir,
      linked: gitDir !== commonDir,
      config: own === null ? config : null,
    };
  }
}

/** The settings under every `[section "name"]`, or null when git writes them another way. */
function readNamedSettings(config: string, section: string) {
  const settings: Array<{ name: string; key: string; value: string }> = [];
  let name: string | null = null;
  for (const line of config.split(/\r?\n/)) {
    if (line.endsWith("\\")) return null;
    if (/^\s*(?:[#;].*)?$/.test(line)) continue;
    if (/^\s*\[/.test(line)) {
      const header = /^\s*\[([\w-]+)(?:\s+"([^"\\]*)")?\]\s*$/.exec(line);
      if (header === null) return null;
      name = header[1]!.toLowerCase() === section ? (header[2] ?? null) : null;
      continue;
    }
    if (name === null) continue;
    const setting = /^\s*([a-z][\w-]*)\s*=\s*([^"\\#;]*?)\s*$/i.exec(line);
    if (setting === null) return null;
    settings.push({ name, key: setting[1]!.toLowerCase(), value: setting[2]! });
  }
  return settings;
}

/** What `HEAD` names: a branch ref, or a commit when it is detached. Null when it is neither. */
async function readHead(layout: Layout) {
  const text = (await readIfThere(NodePath.join(layout.gitDir, "HEAD")))?.trim() ?? "";
  if (OBJECT_ID.test(text)) return { ref: null, commit: text };
  const ref = /^ref: (refs\/heads\/.+)$/.exec(text)?.[1];
  return ref !== undefined && BRANCH_REF.test(ref) ? { ref, commit: null } : null;
}

/** A branch ref with symbolic refs followed, and its commit. Null when there is no such ref. */
async function readRef(
  layout: Layout,
  ref: string,
  depth = 0,
): Promise<{ readonly ref: string; readonly commit: string } | null> {
  if (depth > 5 || !BRANCH_REF.test(ref)) throw new Error("unsupported ref");
  // Loose first: git writes packed-refs before it deletes the loose file.
  const loose = (await readIfThere(NodePath.join(layout.commonDir, ref)))?.trim();
  if (loose !== undefined) {
    if (OBJECT_ID.test(loose)) return { ref, commit: loose };
    if (loose.startsWith("ref: ")) return readRef(layout, loose.slice(5), depth + 1);
    throw new Error("unreadable ref");
  }
  const packed = (await readIfThere(NodePath.join(layout.commonDir, "packed-refs"))) ?? "";
  for (const line of packed.split("\n")) {
    if (line.trimEnd().endsWith(` ${ref}`)) return { ref, commit: line.split(" ")[0]! };
  }
  return null;
}

interface Reply {
  readonly lines: ReadonlyArray<string>;
  readonly exitCode?: number;
  readonly stderr?: string;
}

async function answerSymbolicRef(layout: Layout, args: ReadonlyArray<string>) {
  const flags = args.slice(0, -1);
  const quiet = flags.some((flag) => flag === "--quiet" || flag === "-q");
  const known = flags.every((flag) => ["--quiet", "-q", "--short"].includes(flag));
  if (args.at(-1) !== "HEAD" || !quiet || !known) return null;
  const head = await readHead(layout);
  if (head === null) return null;
  if (head.ref === null) return { lines: [], exitCode: 1 } satisfies Reply;
  return {
    lines: [flags.includes("--short") ? head.ref.slice("refs/heads/".length) : head.ref],
  } satisfies Reply;
}

async function answerRevParse(layout: Layout, args: ReadonlyArray<string>): Promise<Reply | null> {
  const atRoot = layout.cwd === layout.root;
  const absolute = args.includes("--path-format=absolute");
  // Git prints a path in the main checkout relative to the working directory.
  const gitPath = (target: string) => {
    if (absolute || layout.linked) return gitSlashes(target);
    return atRoot ? gitSlashes(NodePath.relative(layout.root, target)) : null;
  };
  const lines: string[] = [];
  let revision: string | null = null;
  for (let index = 0; index < args.length; index++) {
    const arg = args[index]!;
    let line: string | null;
    switch (arg) {
      case "--verify":
      case "--quiet":
      case "--symbolic-full-name":
      case "--path-format=absolute":
      case "--end-of-options":
        continue;
      case "--is-inside-work-tree":
        line = "true";
        break;
      case "--show-toplevel":
        line = gitSlashes(layout.root);
        break;
      case "--absolute-git-dir":
        line = gitSlashes(layout.gitDir);
        break;
      case "--git-common-dir":
        line = gitPath(layout.commonDir);
        break;
      case "--git-path": {
        const name = args[++index];
        if (name === undefined || !GIT_PATHS.has(name)) return null;
        line = gitPath(NodePath.join(layout.gitDir, name));
        break;
      }
      case "--show-prefix":
        line = atRoot ? "" : `${gitSlashes(NodePath.relative(layout.root, layout.cwd))}/`;
        break;
      default:
        if (arg.startsWith("-") || revision !== null || index !== args.length - 1) return null;
        revision = arg;
        continue;
    }
    if (line === null) return null;
    lines.push(line);
  }
  if (revision === null) return args.includes("--verify") ? null : { lines };

  const name = revision.replace(/\^\{commit\}$/, "");
  const symbolic = args.includes("--symbolic-full-name");
  if (name !== "HEAD" && !BRANCH_REF.test(name)) return null;
  const head = name === "HEAD" ? await readHead(layout) : { ref: name, commit: null };
  if (head === null) return null;
  const found =
    head.ref === null ? { ref: "HEAD", commit: head.commit } : await readRef(layout, head.ref);
  if (found !== null) return { lines: [...lines, symbolic ? found.ref : found.commit] };
  // Without --verify git echoes the name and explains itself at length.
  if (!args.includes("--verify")) return null;
  return args.includes("--quiet")
    ? { lines, exitCode: 1 }
    : { lines, exitCode: 128, stderr: "fatal: Needed a single revision\n" };
}

async function answerRemote(layout: Layout, args: ReadonlyArray<string>): Promise<Reply | null> {
  if (args.length > 0 || layout.config === null) return null;
  const settings = readNamedSettings(layout.config, "remote");
  return settings && { lines: [...new Set(settings.map(({ name }) => name))].toSorted() };
}

const NAMED_SETTING = /^(branch|remote)\.(.+)\.([\w-]+)$/;

async function answerConfig(layout: Layout, args: ReadonlyArray<string>): Promise<Reply | null> {
  const [, section, name, key] = NAMED_SETTING.exec(args[1] ?? "") ?? [];
  if (args[0] !== "--get" || args.length !== 2 || section === undefined) return null;
  const settings = layout.config === null ? null : readNamedSettings(layout.config, section);
  if (settings === null) return null;
  const setting = settings.findLast((at) => at.name === name && at.key === key?.toLowerCase());
  return setting === undefined ? { lines: [], exitCode: 1 } : { lines: [setting.value] };
}

const ANSWERS: Readonly<Record<string, (layout: Layout, args: string[]) => Promise<Reply | null>>> =
  {
    "rev-parse": answerRevParse,
    "symbolic-ref": answerSymbolicRef,
    remote: answerRemote,
    config: answerConfig,
  };

/** Git's answer to a read-only question, or null when only git can give it. */
export async function answerFromDisk({ cwd, args, env }: GitQuery): Promise<DiskAnswer | null> {
  const [command = "", ...rest] = args;
  const reader = ANSWERS[command];
  if (reader === undefined) return null;
  if (Object.keys(env ?? {}).some((name) => REPOSITORY_ENV.test(name) && env?.[name])) return null;
  try {
    const layout = await readLayout(cwd);
    if (layout === null) return null;
    const reply = await reader(layout, rest);
    if (reply === null) return null;
    const exitCode = reply.exitCode ?? 0;
    return {
      exitCode,
      stdout: reply.lines.map((line) => `${line}\n`).join(""),
      stderr: reply.stderr ?? "",
      commonDir: layout.commonDir,
      form: [
        ...args.map((arg) =>
          arg.startsWith("refs/") ? "<ref>" : arg.replace(NAMED_SETTING, "$1.<name>.$3"),
        ),
        exitCode,
        layout.linked,
      ].join(" "),
    };
  } catch {
    // A file changed or was locked while it was read. Git waits and retries; this does not.
    return null;
  }
}

interface Confirmed {
  readonly repositories: Set<string>;
  readonly forms: Set<string>;
}
export const nothingConfirmed = (): Confirmed => ({ repositories: new Set(), forms: new Set() });
const shared = nothingConfirmed();

/**
 * Remembers what git confirmed. An answer from disk stands in for git only once git has given the
 * same answer in that repository, which also shows git accepts the repository's owner, and to that
 * form of question. Until then git is asked, and its answer is the one used.
 */
export function makeDiskAnswers(platform: NodeJS.Platform, confirmed: Confirmed = shared) {
  const { repositories, forms } = confirmed;
  return <A, E, R>(
    query: GitQuery,
    use: {
      /** The caller's result for an answer from disk, or null when it needs git's own failure. */
      readonly fromDisk: (answer: DiskAnswer) => A | null;
      readonly outcome: (result: A) => GitOutcome;
    },
    launch: Effect.Effect<A, E, R>,
  ): Effect.Effect<A, E, R> =>
    platform !== "win32" || ANSWERS[query.args[0] ?? ""] === undefined
      ? launch
      : Effect.gen(function* () {
          const answer = yield* Effect.promise(() => answerFromDisk(query));
          if (answer === null) return yield* launch;
          if (repositories.has(answer.commonDir) && forms.has(answer.form)) {
            const result = use.fromDisk(answer);
            if (result !== null) return result;
          }
          const result = yield* launch;
          const outcome = use.outcome(result);
          if (outcome.exitCode === answer.exitCode && outcome.stdout === answer.stdout) {
            repositories.add(answer.commonDir);
            forms.add(answer.form);
          }
          return result;
        });
}

/** The URL of `origin` as the checkout at `folder` itself records it, or null when it has none. */
export async function originUrlFromDisk(folder: string): Promise<string | null> {
  try {
    const layout = await readLayout(folder);
    const remotes = layout?.config ? readNamedSettings(layout.config, "remote") : null;
    return remotes?.find(({ name, key }) => name === "origin" && key === "url")?.value ?? null;
  } catch {
    return null;
  }
}
