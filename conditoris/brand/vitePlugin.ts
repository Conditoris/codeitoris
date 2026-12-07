// @effect-diagnostics nodeBuiltinImport:off - A Vite plugin hook, outside any Effect runtime.
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

import { renameAppPhrases } from "./appNamePhrases.ts";

const APP_NAME = "Codeitoris";
// German translations join the name into compounds such as "T3-Code-Server".
const UPSTREAM_APP_NAME = /T3[ -]Code/g;

interface TransformResult {
  readonly code: string;
  readonly map: null;
}

// The rename never adds or removes a line, so `map: null` keeps every line mapping right; only
// columns after a renamed string on the same line drift.
export function rewriteBrand(code: string): TransformResult | null {
  const renamed = renameAppPhrases(code.replace(UPSTREAM_APP_NAME, APP_NAME));
  return renamed === code ? null : { code: renamed, map: null };
}

// Vite copies public files verbatim, so the web manifest is renamed after it is written.
const COPIED_FILES = ["manifest.webmanifest"];

function renameCopiedFiles(outDir: string): void {
  for (const name of COPIED_FILES) {
    const file = NodePath.join(outDir, name);
    if (!NodeFS.existsSync(file)) continue;
    const renamed = rewriteBrand(NodeFS.readFileSync(file, "utf8"));
    if (renamed) NodeFS.writeFileSync(file, renamed.code);
  }
}

function isOwnSource(id: string): boolean {
  return !/[\\/]node_modules[\\/]/.test(id) && !id.startsWith("\0");
}

/**
 * Renames "T3 Code" in built strings so upstream's source stays untouched. Runs after the GT
 * compiler, which hashes translation keys from the original English. Skipped under Vitest so
 * upstream's tests see upstream's text.
 */
export function codeitorisBrand() {
  return {
    name: "codeitoris:brand",
    enforce: "post" as const,
    transform(code: string, id: string) {
      if (process.env.VITEST || !isOwnSource(id)) return null;
      return rewriteBrand(code);
    },
    transformIndexHtml: {
      order: "post" as const,
      handler: (html: string) => rewriteBrand(html)?.code ?? html,
    },
    writeBundle(options: { readonly dir?: string }) {
      if (options.dir) renameCopiedFiles(options.dir);
    },
  };
}
