/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import { StreamLanguage, type StreamParser } from "@codemirror/language";

/** How the viewer reads a file: its highlighting, and whether its strings carry MiniMessage. */
export interface FileLanguage {
  readonly label: string;
  readonly load: () => Promise<StreamLanguage<unknown>>;
}

const stream = <T>(parser: StreamParser<T>) =>
  StreamLanguage.define(parser) as StreamLanguage<unknown>;

const KOTLIN: FileLanguage = {
  label: "Kotlin",
  load: () => import("@codemirror/legacy-modes/mode/clike").then((mode) => stream(mode.kotlin)),
};
const JAVA: FileLanguage = {
  label: "Java",
  load: () => import("@codemirror/legacy-modes/mode/clike").then((mode) => stream(mode.java)),
};
const YAML: FileLanguage = {
  label: "YAML",
  load: () => import("@codemirror/legacy-modes/mode/yaml").then((mode) => stream(mode.yaml)),
};
const PROPERTIES: FileLanguage = {
  label: "Properties",
  load: () =>
    import("@codemirror/legacy-modes/mode/properties").then((mode) => stream(mode.properties)),
};
const TOML: FileLanguage = {
  label: "TOML",
  load: () => import("@codemirror/legacy-modes/mode/toml").then((mode) => stream(mode.toml)),
};
const JSON_LANGUAGE: FileLanguage = {
  label: "JSON",
  load: () => import("@codemirror/legacy-modes/mode/javascript").then((mode) => stream(mode.json)),
};

// The fork's own code is TypeScript, so its viewer reads that too.
const TYPESCRIPT: FileLanguage = {
  label: "TypeScript",
  load: () =>
    import("@codemirror/legacy-modes/mode/javascript").then((mode) => stream(mode.typescript)),
};
const JAVASCRIPT: FileLanguage = {
  label: "JavaScript",
  load: () =>
    import("@codemirror/legacy-modes/mode/javascript").then((mode) => stream(mode.javascript)),
};

const BY_EXTENSION: Readonly<Record<string, FileLanguage>> = {
  kt: KOTLIN,
  kts: { ...KOTLIN, label: "Gradle Kotlin script" },
  java: JAVA,
  yml: YAML,
  yaml: YAML,
  properties: PROPERTIES,
  conf: PROPERTIES,
  cfg: PROPERTIES,
  ini: PROPERTIES,
  toml: TOML,
  json: JSON_LANGUAGE,
  mcmeta: JSON_LANGUAGE,
  ts: TYPESCRIPT,
  tsx: TYPESCRIPT,
  mts: TYPESCRIPT,
  js: JAVASCRIPT,
  jsx: JAVASCRIPT,
  mjs: JAVASCRIPT,
};

const extensionOf = (path: string) => {
  const name = path.split("/").at(-1) ?? path;
  const dot = name.lastIndexOf(".");
  return dot <= 0 ? "" : name.slice(dot + 1).toLowerCase();
};

/** Null for a file the viewer shows as plain text. */
export const languageOf = (path: string): FileLanguage | null =>
  BY_EXTENSION[extensionOf(path)] ?? null;

// Lang files are config files under a `lang` or `messages` folder, or named after one.
const LANG_PATH =
  /(^|\/)(lang|langs|language|languages|locale|locales|messages|translations)(\/|[._-][^/]*$)/i;
const LANG_EXTENSIONS = new Set(["yml", "yaml", "properties", "json", "toml"]);

/** Whether the file's strings are MiniMessage, so tags are marked and each string has a preview. */
export const isLangFile = (path: string) =>
  LANG_EXTENSIONS.has(extensionOf(path)) && LANG_PATH.test(path);
