import { describe, expect, it } from "vite-plus/test";

import { isLangFile, languageOf } from "./languages";
import { langStringOn, parseMiniMessage } from "./minimessage";

const textOf = (input: string) =>
  parseMiniMessage(input)
    .map((span) => span.text)
    .join("");

describe("parseMiniMessage", () => {
  it("colours a gradient from its first stop to its last", () => {
    const spans = parseMiniMessage("<gradient:#ff0000:#0000ff>abc</gradient>");
    expect(spans.map((span) => span.style.color)).toEqual(["#ff0000", "#800080", "#0000ff"]);
  });

  it("keeps a decoration and a placeholder inside a gradient", () => {
    const spans = parseMiniMessage("<gradient:gold:red><bold>Hi</bold> <player></gradient>");
    expect(spans[0]).toMatchObject({ text: "H", kind: "text", style: { bold: true } });
    expect(spans.find((span) => span.kind === "placeholder")?.text).toBe("<player>");
    expect(textOf("<gradient:gold:red><bold>Hi</bold> <player></gradient>")).toBe("Hi <player>");
  });

  it("reads named, hex and argument colours and closes them", () => {
    const spans = parseMiniMessage("<red>a</red><#00ff00>b</#00ff00><color:aqua>c</color>d");
    expect(spans.map((span) => span.style.color)).toEqual(["#ff5555", "#00ff00", "#55ffff", null]);
  });

  it("turns a decoration off with a negated tag and everything off with reset", () => {
    const spans = parseMiniMessage("<b>a<!b>b</!b>c<reset>d");
    expect(spans.map((span) => span.style.bold)).toEqual([true, false, true, false]);
  });

  it("shows click and hover as markers, and {0} and %name% as placeholders", () => {
    const spans = parseMiniMessage("<click:run_command:/spawn>Go</click> {0} %balance%");
    expect(spans.map((span) => [span.kind, span.text])).toEqual([
      ["event", "click"],
      ["text", "Go"],
      ["text", " "],
      ["placeholder", "{0}"],
      ["text", " "],
      ["placeholder", "%balance%"],
    ]);
  });

  it("keeps an escaped tag as text", () => {
    expect(textOf("\\<red> is literal")).toBe("<red> is literal");
  });
});

describe("langStringOn", () => {
  it("finds the string in YAML, properties and JSON lines", () => {
    expect(langStringOn('welcome: "<green>Hello <player>"')).toBe("<green>Hello <player>");
    expect(langStringOn("welcome=<green>Hello")).toBe("<green>Hello");
    expect(langStringOn('  "welcome": "<b>Hi</b>",')).toBe("<b>Hi</b>");
    expect(langStringOn("  - '<red>Line'")).toBe("<red>Line");
  });

  it("skips lines without MiniMessage", () => {
    expect(langStringOn("welcome: Hello")).toBeNull();
    expect(langStringOn("# <red>comment")).toBeNull();
    expect(langStringOn("section:")).toBeNull();
  });
});

describe("languages", () => {
  it("highlights the plan's languages and reads Gradle scripts as Kotlin", () => {
    expect(languageOf("src/Portal.kt")?.label).toBe("Kotlin");
    expect(languageOf("build.gradle.kts")?.label).toBe("Gradle Kotlin script");
    expect(languageOf("src/Portal.java")?.label).toBe("Java");
    expect(languageOf("config.yml")?.label).toBe("YAML");
    expect(languageOf("server.properties")?.label).toBe("Properties");
    expect(languageOf("README")).toBeNull();
  });

  it("treats strings in lang folders and message files as MiniMessage", () => {
    expect(isLangFile("plugins/shop/lang/en_us.yml")).toBe(true);
    expect(isLangFile("src/main/resources/messages.yml")).toBe(true);
    expect(isLangFile("src/main/resources/config.yml")).toBe(false);
    expect(isLangFile("lang/Readme.md")).toBe(false);
  });
});
