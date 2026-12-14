import {
  isInsideMarkdownCode,
  replaceComposerContextReferences,
} from "@t3tools/shared/composerContextReferences";

const WORDS = "hot-?fix|quick(?:ly)?[^\\S\\n]+fix";
const CANDIDATE = new RegExp(WORDS, "iu");
// Not inside a longer word, a path, a branch name, a file name, a mention or a command.
const SPOKEN = new RegExp(
  `(?<![\\p{L}\\p{N}_/\\\\.@$#-])(?:${WORDS})(?![\\p{L}\\p{N}_/\\\\-]|\\.[\\p{L}\\p{N}])`,
  "giu",
);
const COMMAND = /^\s*\/[\p{L}\p{N}]/u;

/** The lines of a paste that would open the hotfix window if someone had typed them. */
export const pastedHotfixLines = (text: string): ReadonlyArray<string> =>
  CANDIDATE.test(text)
    ? text
        .split(/\r?\n/u)
        .map((line) => line.trim())
        .filter((line) => CANDIDATE.test(line))
    : [];

/**
 * Whether the person asks for a hotfix in their own words. Code, pasted lines, attachment chips and
 * slash commands don't count.
 */
export function asksForHotfix(prompt: string, pastedLines: ReadonlyArray<string> = []): boolean {
  if (!CANDIDATE.test(prompt) || COMMAND.test(prompt)) return false;
  // The last copy of a line goes, so typing the same words before pasting them still counts.
  const typed = pastedLines.reduce((text, line) => {
    const at = text.lastIndexOf(line);
    return at === -1 ? text : `${text.slice(0, at)} ${text.slice(at + line.length)}`;
  }, prompt);
  const own = replaceComposerContextReferences(typed, () => " ");
  return [...own.matchAll(SPOKEN)].some((match) => !isInsideMarkdownCode(own, match.index + 1));
}
