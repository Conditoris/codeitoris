import { hashContent } from "gt-i18n/internal";
import { initializeGT, m, msg, setLocale } from "gt-i18n";
import { beforeAll, describe, expect, it } from "vite-plus/test";

import german from "../i18n/translations/de.json" with { type: "json" };
import english from "../i18n/translations/en.json" with { type: "json" };
import { withRenamedSourceKeys } from "./brandedCatalog.ts";

// Stands in for the brand plugin, which renames strings in the bundle, en.json included.
function renamed<Tree>(tree: Tree): Tree {
  if (typeof tree === "string") {
    return tree.replace(/T3 Code/g, "Codeitoris").replace(/T3 home/g, "Codeitoris home") as Tree;
  }
  return Array.isArray(tree) ? (tree.map(renamed) as Tree) : tree;
}

const renamedEnglish = Object.fromEntries(
  Object.entries(english).map(([key, source]) => [key, renamed(source)]),
);

describe("desktop catalogue keys after the brand rename", () => {
  beforeAll(async () => {
    await initializeGT({
      defaultLocale: "en",
      locales: ["en", "de"],
      loadTranslations: async () => withRenamedSourceKeys(german, renamedEnglish),
    });
    await setLocale("de");
  });

  // Only a source that hashes to its own key can be re-keyed; the others carry a `context`.
  it("hashes every English source that names the app to its own key", () => {
    for (const [key, source] of Object.entries(english)) {
      if (!JSON.stringify(source).includes("T3")) continue;
      expect(hashContent(source as string, { $format: "MESSAGE_TREE" }), key).toBe(key);
    }
  });

  it("translates a renamed plain message", () => {
    expect(m(msg("This Codeitoris home is unavailable"))).toBe(german["eb7a98801da6a8d7"]);
  });

  it("translates a renamed message with values", () => {
    expect(
      m(msg`Downloading ${{ version: "1.2.3" }}. Codeitoris restarts when the download is done.`),
    ).toBe("1.2.3 wird heruntergeladen. T3 Code startet neu, wenn der Download fertig ist.");
  });

  it("keeps every existing translation under its own key", () => {
    const rekeyed = withRenamedSourceKeys(german, renamedEnglish);
    for (const [key, translation] of Object.entries(german)) expect(rekeyed[key]).toBe(translation);
  });
});
