// @effect-diagnostics nodeBuiltinImport:off - Reads the translation catalogues the apps ship.
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

import { describe, expect, it } from "vite-plus/test";

import { APP_NAME_PHRASES, renameAppPhrases } from "./appNamePhrases.ts";
import { rewriteBrand } from "./vitePlugin.ts";

const REPO_ROOT = NodePath.resolve(import.meta.dirname, "../..");
// The mobile app is not part of Codeitoris, so its catalogues are left out.
const CATALOGUE_DIRS = ["apps/web/src/i18n/translations", "apps/desktop/src/i18n/translations"];
const LEFT_AS_T3 = /(?<![\p{L}\p{N}_])T3(?![\p{L}\p{N}_])(?![ -](?:Chat|Connect)\b)(?! Tools\b)/gu;

function stringsIn(value: unknown): ReadonlyArray<string> {
  if (typeof value === "string") return [value];
  if (value !== null && typeof value === "object") return Object.values(value).flatMap(stringsIn);
  return [];
}

const catalogues = CATALOGUE_DIRS.flatMap((dir) =>
  NodeFS.readdirSync(NodePath.join(REPO_ROOT, dir))
    .filter((file) => file.endsWith(".json"))
    .map((file) => ({
      file: `${dir}/${file}`,
      locale: file.slice(0, -".json".length),
      strings: stringsIn(
        JSON.parse(NodeFS.readFileSync(NodePath.join(REPO_ROOT, dir, file), "utf8")),
      ),
    })),
);

const countMatches = (text: string, patterns: ReadonlyArray<RegExp>) =>
  patterns.reduce((count, pattern) => count + [...text.matchAll(pattern)].length, 0);

describe("app name phrases", () => {
  it("has phrases for every language the app ships", () => {
    expect(catalogues.length).toBeGreaterThan(0);
    for (const { file, locale } of catalogues) {
      expect(APP_NAME_PHRASES[locale], `${file} has no entry in APP_NAME_PHRASES`).toBeDefined();
    }
  });

  // A failure here is a new upstream string. Add its phrase to `rename` if "T3" means the app,
  // or to `keep` if it means T3 the company.
  it.each(catalogues.map((catalogue) => [catalogue.file, catalogue] as const))(
    "leaves no unclassified T3 in %s",
    (_file, { locale, strings }) => {
      const { keep } = APP_NAME_PHRASES[locale]!;
      const unclassified = strings.flatMap((text) => {
        const renamed = renameAppPhrases(rewriteBrand(text)?.code ?? text);
        const left = [...renamed.matchAll(LEFT_AS_T3)].length;
        return left === countMatches(renamed, keep) ? [] : [text];
      });
      expect(unclassified).toEqual([]);
    },
  );

  it.each(catalogues.map((catalogue) => [catalogue.file, catalogue] as const))(
    "keeps every reference to T3 the company in %s",
    (_file, { locale, strings }) => {
      const { keep } = APP_NAME_PHRASES[locale]!;
      for (const text of strings) {
        expect(countMatches(renameAppPhrases(text), keep), text).toBe(countMatches(text, keep));
      }
    },
  );

  it("renames the app and leaves T3's services and team alone", () => {
    expect(renameAppPhrases("Reading a T3 thread on the T3 server")).toBe(
      "Reading a Codeitoris thread on the Codeitoris server",
    );
    expect(renameAppPhrases("Der T3-Server liest einen T3-Thread")).toBe(
      "Der Codeitoris-Server liest einen Codeitoris-Thread",
    );
    expect(renameAppPhrases("读取 T3 会话")).toBe("读取 Codeitoris 会话");
    const untouched = "Send it to the T3 team, link T3 Chat and turn on T3 Connect.";
    expect(renameAppPhrases(untouched)).toBe(untouched);
    const liability = "Die Haftung von T3 Tools ist beschränkt.";
    expect(renameAppPhrases(liability)).toBe(liability);
  });

  it("leaves code that only looks like the name alone", () => {
    const code = [
      "Add-Type -Namespace T3 -Name Env",
      "[T3.Env]::SendMessageTimeout()",
      'const header = "T3-Mode-Limit";',
      "const T3_HOME = env.T3CODE_HOME;",
      String.raw`/Unable to connect to the T3 server WebSocket\./i,`,
    ].join("\n");
    expect(renameAppPhrases(code)).toBe(code);
  });
});
