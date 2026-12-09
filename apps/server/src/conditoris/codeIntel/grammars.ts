// @effect-diagnostics nodeBuiltinImport:off globalFetch:off extendsNativeError:off -- the index runs as plain async code outside the Effect runtime, so a request never pays a fiber hop per parsed file.
import * as NodeCrypto from "node:crypto";
import * as NodeFSP from "node:fs/promises";
import * as NodeModule from "node:module";
import * as NodePath from "node:path";

import type * as TreeSitter from "web-tree-sitter";

// web-tree-sitter is external to the CLI bundle; Node single-executables can load it from disk only with require.
const requireTreeSitter = NodeModule.createRequire(import.meta.url);
const loadTreeSitter = () => requireTreeSitter("web-tree-sitter") as typeof TreeSitter;

export type GrammarName = "kotlin" | "java";

/**
 * The tree-sitter grammars, from each grammar's GitHub release, pinned by checksum. The same
 * files ship in the grammars' npm packages; those packages also carry native builds and runtime
 * dependencies the server has no use for, so the server fetches the wasm alone, once per machine.
 */
const GRAMMARS: Readonly<Record<GrammarName, { readonly url: string; readonly sha256: string }>> = {
  kotlin: {
    url: "https://github.com/tree-sitter-grammars/tree-sitter-kotlin/releases/download/v1.1.0/tree-sitter-kotlin.wasm",
    sha256: "7009d69453bc8735e438b2818a633efb21c88f99782769abba60dffedfab73f7",
  },
  java: {
    url: "https://github.com/tree-sitter/tree-sitter-java/releases/download/v0.23.5/tree-sitter-java.wasm",
    sha256: "4fdeac4ca6ca089f06c6f7e562abcac1733cd465728cc7031ebb73c2019122c4",
  },
};

export class GrammarUnavailableError extends Error {}

const sha256Of = (bytes: Uint8Array) => NodeCrypto.createHash("sha256").update(bytes).digest("hex");

async function grammarBytes(name: GrammarName, cacheDir: string): Promise<Uint8Array> {
  const { url, sha256 } = GRAMMARS[name];
  const file = NodePath.join(cacheDir, `${sha256}.wasm`);
  const cached = await NodeFSP.readFile(file).catch(() => null);
  if (cached !== null && sha256Of(cached) === sha256) return cached;
  const response = await fetch(url).catch((error: unknown) => {
    throw new GrammarUnavailableError(
      `Codeitoris could not download the ${name} grammar: ${error instanceof Error ? error.message : String(error)}`,
    );
  });
  if (!response.ok) {
    throw new GrammarUnavailableError(
      `Codeitoris could not download the ${name} grammar: GitHub answered HTTP ${response.status}.`,
    );
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (sha256Of(bytes) !== sha256) {
    throw new GrammarUnavailableError(
      `The ${name} grammar from GitHub failed its checksum, so Codeitoris did not use it.`,
    );
  }
  await NodeFSP.mkdir(cacheDir, { recursive: true });
  const partial = `${file}.${process.pid}.partial`;
  await NodeFSP.writeFile(partial, bytes);
  await NodeFSP.rename(partial, file);
  return bytes;
}

/** One parser per grammar, loaded on first use. A failed load is tried again next time. */
export function createParsers(cacheDir: string) {
  let runtime: Promise<void> | null = null;
  const parsers = new Map<GrammarName, Promise<TreeSitter.Parser>>();
  return (name: GrammarName): Promise<TreeSitter.Parser> => {
    const existing = parsers.get(name);
    if (existing !== undefined) return existing;
    const { Language, Parser } = loadTreeSitter();
    runtime ??= Parser.init().catch((error: unknown) => {
      runtime = null;
      throw error;
    });
    const loading = runtime
      .then(() => grammarBytes(name, cacheDir))
      .then((bytes) => Language.load(bytes))
      .then((language) => {
        const parser = new Parser();
        parser.setLanguage(language);
        return parser;
      });
    loading.catch(() => parsers.delete(name));
    parsers.set(name, loading);
    return loading;
  };
}

export type ParserSource = ReturnType<typeof createParsers>;
