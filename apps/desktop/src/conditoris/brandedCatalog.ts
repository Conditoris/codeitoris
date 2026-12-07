import { hashContent } from "gt-i18n/internal";

type Catalog = Readonly<Record<string, unknown>>;

/**
 * Files each translation again under the hash of its English source as bundled, which the brand
 * plugin has renamed, since the main process hashes renamed `msg()` sources at run time.
 * `english` is the bundled `en.json`. A key it already uses is never replaced.
 */
export function withRenamedSourceKeys(translations: Catalog, english: Catalog): Catalog {
  const renamedKeys = Object.entries(english).flatMap(([key, source]) => {
    const translation = translations[key];
    if (translation === undefined) return [];
    const renamedKey = hashContent(source as string, { $format: "MESSAGE_TREE" });
    return renamedKey === key || renamedKey in english ? [] : [[renamedKey, translation] as const];
  });
  return renamedKeys.length === 0
    ? translations
    : { ...translations, ...Object.fromEntries(renamedKeys) };
}
