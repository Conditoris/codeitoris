// @effect-diagnostics nodeBuiltinImport:off -- reads files and runs git grep directly; see grammars.ts.
import * as NodeChildProcess from "node:child_process";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";

import type { CodeLocation } from "@conditoris/client/codeIntel";
import type { Node } from "web-tree-sitter";

import { unsetInheritedRepositoryEnv } from "../../vcs/VcsProcess.ts";
import type { GrammarName, ParserSource } from "./grammars.ts";

export interface Declaration {
  readonly name: string;
  readonly kind: string;
  /** 1-based. */
  readonly line: number;
  readonly column: number;
  /** The enclosing class or object, if any. */
  readonly container: string | null;
  /** The declaration's first lines, up to its body. */
  readonly signature: string;
}

const KOTLIN_KINDS: Readonly<Record<string, string>> = {
  class_declaration: "class",
  object_declaration: "object",
  function_declaration: "function",
  property_declaration: "property",
  type_alias: "typealias",
  enum_entry: "enum entry",
  class_parameter: "property",
  secondary_constructor: "constructor",
};

const JAVA_KINDS: Readonly<Record<string, string>> = {
  class_declaration: "class",
  interface_declaration: "interface",
  enum_declaration: "enum",
  record_declaration: "record",
  annotation_type_declaration: "annotation",
  method_declaration: "method",
  constructor_declaration: "constructor",
  variable_declarator: "field",
  enum_constant: "enum entry",
};

const CONTAINERS = new Set([
  "class_declaration",
  "object_declaration",
  "interface_declaration",
  "enum_declaration",
  "record_declaration",
  "companion_object",
]);

const BODIES = new Set([
  "class_body",
  "enum_class_body",
  "function_body",
  "block",
  "interface_body",
  "enum_body",
  "constructor_body",
  "annotation_type_body",
]);

function kotlinKind(node: Node): string {
  if (node.type !== "class_declaration") return KOTLIN_KINDS[node.type]!;
  if (node.children.some((child) => child.type === "interface")) return "interface";
  const modifiers = node.children.find((child) => child.type === "modifiers")?.text ?? "";
  if (/\benum\b/.test(modifiers)) return "enum class";
  if (/\bannotation\b/.test(modifiers)) return "annotation";
  return "class";
}

function nameOf(node: Node): Node | null {
  const named = node.childForFieldName("name");
  if (named !== null) return named;
  if (node.type === "property_declaration") {
    const variable = node.namedChildren.find((child) => child?.type === "variable_declaration");
    return variable?.namedChildren.find((child) => child?.type === "identifier") ?? null;
  }
  if (node.type === "secondary_constructor") return null;
  return node.namedChildren.find((child) => child?.type === "identifier") ?? null;
}

// A constructor parameter is a property only with `val` or `var`.
const isPropertyParameter = (node: Node) =>
  node.children.some((child) => child?.type === "val" || child?.type === "var");

/** The declaration's text up to its body or initialiser, at most three lines. */
function signatureOf(node: Node): string {
  const body = node.namedChildren.find((child) => child !== null && BODIES.has(child.type));
  const end = body === undefined ? node.endIndex : body.startIndex;
  const text = node.text.slice(0, end - node.startIndex).trimEnd();
  const lines = text.split("\n");
  const head = lines.slice(0, 3).join("\n");
  const clipped = lines.length > 3 ? `${head} …` : head;
  return clipped.replace(/\s*[={]\s*$/, "");
}

/** Every named declaration in a parsed file, in document order. */
export function declarationsOf(root: Node, grammar: GrammarName): ReadonlyArray<Declaration> {
  const kinds = grammar === "kotlin" ? KOTLIN_KINDS : JAVA_KINDS;
  const found: Declaration[] = [];
  const visit = (node: Node, container: string | null) => {
    let inner = container;
    if (Object.hasOwn(kinds, node.type)) {
      const include = node.type !== "class_parameter" || isPropertyParameter(node);
      const name = include ? nameOf(node) : null;
      if (name !== null) {
        const declaration = node.type === "variable_declarator" ? (node.parent ?? node) : node;
        found.push({
          name: name.text,
          kind: grammar === "kotlin" ? kotlinKind(node) : kinds[node.type]!,
          line: name.startPosition.row + 1,
          column: name.startPosition.column + 1,
          container,
          signature: signatureOf(declaration),
        });
        if (CONTAINERS.has(node.type)) inner = name.text;
      }
    }
    for (const child of node.namedChildren) if (child !== null) visit(child, inner);
  };
  visit(root, null);
  return found;
}

export const grammarOf = (path: string): GrammarName | null => {
  if (path.endsWith(".kt") || path.endsWith(".kts")) return "kotlin";
  if (path.endsWith(".java")) return "java";
  return null;
};

const SOURCE_GLOBS = ["*.kt", "*.kts", "*.java"];
// A word in more files than this is too common to be worth parsing every file it is in.
const MAX_PARSED_FILES = 60;
const MAX_REFERENCES = 300;
const MAX_FILE_BYTES = 2 * 1024 * 1024;
const GREP_TIMEOUT_MS = 10_000;
const GREP_OUTPUT_BYTES = 16 * 1024 * 1024;
// Kotlin and Java keywords that start a declaration. A line holding the word and one of these is
// where a declaration most likely is.
const DECLARING_LINE =
  /\b(class|interface|object|fun|val|var|typealias|enum|record|void|static|private|public|protected|final)\b/;
const IDENTIFIER = /^[\p{L}_$][\p{L}\p{N}_$]*$/u;

interface GrepHit {
  readonly path: string;
  readonly line: number;
  readonly text: string;
}

/** The environment git runs in, without repository variables inherited from a parent git. */
export const gitEnv = (platform: NodeJS.Platform) => ({
  ...process.env,
  ...unsetInheritedRepositoryEnv(process.env, platform),
});

/** `git grep` for a whole word in the folder's Kotlin and Java files, untracked ones included. */
function grepWord(
  folder: string,
  word: string,
  inRepository: boolean,
  env: NodeJS.ProcessEnv,
): Promise<GrepHit[]> {
  const scope = inRepository ? ["--untracked"] : ["--no-index", "--exclude-standard"];
  const args = [
    "-c",
    "core.quotepath=false",
    "grep",
    ...scope,
    "-n",
    "-z",
    "-I",
    "-w",
    "-F",
    "-e",
    word,
    "--",
    ...SOURCE_GLOBS,
  ];
  return new Promise((resolve, reject) => {
    NodeChildProcess.execFile(
      "git",
      args,
      {
        cwd: folder,
        env,
        maxBuffer: GREP_OUTPUT_BYTES,
        timeout: GREP_TIMEOUT_MS,
        windowsHide: true,
      },
      (error, stdout) => {
        // git grep exits 1 when nothing matches.
        if (error !== null && (error as { code?: unknown }).code !== 1) {
          reject(error);
          return;
        }
        resolve(parseGrep(stdout));
      },
    );
  });
}

/** Parses `git grep -n -z` output: `path\0line\0text\n` per match. */
export function parseGrep(output: string): GrepHit[] {
  const hits: GrepHit[] = [];
  for (const record of output.split("\n")) {
    const first = record.indexOf("\0");
    const second = first === -1 ? -1 : record.indexOf("\0", first + 1);
    if (second === -1) continue;
    hits.push({
      path: record.slice(0, first).replaceAll("\\", "/"),
      line: Number(record.slice(first + 1, second)),
      text: record.slice(second + 1).replace(/\r$/, ""),
    });
  }
  return hits;
}

/** 1-based column of `word` as a whole word in `text`, or 1. */
export function columnOfWord(text: string, word: string): number {
  const pattern = new RegExp(`(?<![\\p{L}\\p{N}_$])${escapeRegExp(word)}(?![\\p{L}\\p{N}_$])`, "u");
  const match = pattern.exec(text);
  return match === null ? 1 : match.index + 1;
}

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

interface CachedFile {
  readonly mtimeMs: number;
  readonly size: number;
  readonly declarations: ReadonlyArray<Declaration>;
}

export interface Tier1Definition extends Declaration {
  readonly path: string;
}

/**
 * Tier 1: declarations found by name. It parses only the files that hold the word, found with
 * `git grep`, so a fresh worktree answers without indexing all of it first. Each parsed file's
 * declarations stay cached until the file changes on disk.
 */
export function createSymbolIndex(parsers: ParserSource, platform: NodeJS.Platform) {
  const env = gitEnv(platform);
  const files = new Map<string, CachedFile>();
  const repositoryChecks = new Map<string, Promise<boolean>>();

  const isRepository = (folder: string) => {
    let check = repositoryChecks.get(folder);
    if (check === undefined) {
      check = new Promise<boolean>((resolve) => {
        NodeChildProcess.execFile(
          "git",
          ["rev-parse", "--is-inside-work-tree"],
          {
            cwd: folder,
            env,
            windowsHide: true,
          },
          (error, stdout) => resolve(error === null && stdout.trim() === "true"),
        );
      });
      repositoryChecks.set(folder, check);
    }
    return check;
  };

  const declarationsIn = async (absolute: string): Promise<ReadonlyArray<Declaration>> => {
    const grammar = grammarOf(absolute);
    if (grammar === null) return [];
    const info = await NodeFSP.stat(absolute).catch(() => null);
    if (info === null || info.size > MAX_FILE_BYTES) return [];
    const cached = files.get(absolute);
    if (cached !== undefined && cached.mtimeMs === info.mtimeMs && cached.size === info.size) {
      return cached.declarations;
    }
    const [text, parser] = await Promise.all([
      NodeFSP.readFile(absolute, "utf8"),
      parsers(grammar),
    ]);
    const tree = parser.parse(text);
    if (tree === null) return [];
    try {
      const declarations = declarationsOf(tree.rootNode, grammar);
      files.set(absolute, { mtimeMs: info.mtimeMs, size: info.size, declarations });
      return declarations;
    } finally {
      tree.delete();
    }
  };

  const definitions = async (
    folder: string,
    word: string,
    fromPath: string | null,
  ): Promise<{ readonly found: ReadonlyArray<Tier1Definition>; readonly truncated: boolean }> => {
    if (!IDENTIFIER.test(word)) return { found: [], truncated: false };
    const hits = await grepWord(folder, word, await isRepository(folder), env);
    const declaring = new Set(
      hits.filter((hit) => DECLARING_LINE.test(hit.text)).map((hit) => hit.path),
    );
    // Enum entries and Java fields often sit on a line with no keyword, so with no declaring
    // line every file holding the word is a candidate.
    const candidates =
      declaring.size > 0 ? [...declaring] : [...new Set(hits.map((hit) => hit.path))];
    const ordered = candidates.toSorted(
      (a, b) => Number(b === fromPath) - Number(a === fromPath) || a.localeCompare(b),
    );
    const parsed = ordered.slice(0, MAX_PARSED_FILES);
    const perFile = await Promise.all(
      parsed.map(async (path) =>
        (await declarationsIn(NodePath.join(folder, path)))
          .filter((declaration) => declaration.name === word)
          .map((declaration) => ({ ...declaration, path })),
      ),
    );
    const typeFirst = /^\p{Lu}/u.test(word);
    const found = perFile
      .flat()
      .toSorted(
        (a, b) =>
          (typeFirst ? Number(isType(b.kind)) - Number(isType(a.kind)) : 0) ||
          Number(b.path === fromPath) - Number(a.path === fromPath) ||
          a.path.localeCompare(b.path) ||
          a.line - b.line,
      );
    return { found, truncated: ordered.length > parsed.length };
  };

  const references = async (
    folder: string,
    word: string,
  ): Promise<{ readonly found: ReadonlyArray<CodeLocation>; readonly truncated: boolean }> => {
    if (!IDENTIFIER.test(word)) return { found: [], truncated: false };
    const hits = await grepWord(folder, word, await isRepository(folder), env);
    return {
      found: hits.slice(0, MAX_REFERENCES).map((hit) => ({
        path: hit.path,
        line: hit.line,
        column: columnOfWord(hit.text, word),
        preview: hit.text.trim(),
        outside: null,
        kind: null,
      })),
      truncated: hits.length > MAX_REFERENCES,
    };
  };

  return { definitions, references };
}

const isType = (kind: string) =>
  [
    "class",
    "interface",
    "object",
    "enum class",
    "enum",
    "record",
    "annotation",
    "typealias",
  ].includes(kind);

export type SymbolIndex = ReturnType<typeof createSymbolIndex>;
