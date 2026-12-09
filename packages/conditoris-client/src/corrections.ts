import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

/**
 * Inline corrections on an agent session, plan section 7.4. A draft holds notes and anchors only:
 * the original code a correction replaces stays on the machine that read it.
 */

export const CorrectionKind = Schema.Literals(["replace", "delete"]);
export type CorrectionKind = typeof CorrectionKind.Type;

// The backend leaves null fields out of its JSON.
const nullWhenMissing = <S extends Schema.Top>(schema: S) =>
  Schema.NullOr(schema).pipe(Schema.withDecodingDefault(Effect.succeed(null)));

export const Correction = Schema.Struct({
  id: Schema.String,
  kind: CorrectionKind,
  /** 1-based and inclusive, in the file as it was when the correction was written. */
  startLine: Schema.Number,
  endLine: Schema.Number,
  note: Schema.String,
  mockup: nullWhenMissing(Schema.String),
});
export type Correction = typeof Correction.Type;

export const DraftFile = Schema.Struct({
  /** `owner/name` on GitHub, or the repository's folder relative to the session folder. */
  repo: Schema.String,
  /** Relative to the session's folder, with `/` separators. */
  path: Schema.String,
  /** HEAD of the file's repository when the corrections were written. */
  commit: nullWhenMissing(Schema.String),
  /** SHA-256 of the file's text when the corrections were written. */
  contentHash: Schema.String,
  /** True when the file equalled its version at `commit`, so Git can give back the original. */
  clean: Schema.Boolean,
  corrections: Schema.Array(Correction),
});
export type DraftFile = typeof DraftFile.Type;

export const DraftState = Schema.Literals(["none", "open", "submitted", "queued"]);
export type DraftState = typeof DraftState.Type;

/** `GET /v1/sessions/{id}/review`. */
export const CorrectionDraftView = Schema.Struct({
  sessionId: Schema.String,
  state: DraftState,
  files: Schema.Array(DraftFile),
  submissionId: nullWhenMissing(Schema.String),
  /** The device label of the machine the session runs on. */
  machine: Schema.String,
  updatedAt: nullWhenMissing(Schema.String),
  submittedAt: nullWhenMissing(Schema.String),
});
export type CorrectionDraftView = typeof CorrectionDraftView.Type;

/** The board's `review` event: a submitted review for a session on this machine. */
export const ReviewDeliveryView = Schema.Struct({
  sessionId: Schema.String,
  submissionId: Schema.String,
  workingDirectory: Schema.String,
  thread: Schema.optionalKey(Schema.NullOr(Schema.String)),
});
export type ReviewDeliveryView = typeof ReviewDeliveryView.Type;

export const REVIEW_MESSAGE_PREFIX = "codeitoris-review:";

/** The code a correction replaced, with up to three lines either side. Kept on one machine only. */
export interface OriginalCode {
  readonly code: string;
  readonly before: string;
  readonly after: string;
}

export const CONTEXT_LINES = 3;

/** `lines` is the file split on `\n`. Lines are 1-based and inclusive. */
export function originalAt(
  lines: ReadonlyArray<string>,
  startLine: number,
  endLine: number,
): OriginalCode {
  const from = Math.max(0, startLine - 1 - CONTEXT_LINES);
  const to = Math.min(lines.length, endLine + CONTEXT_LINES);
  return {
    code: lines.slice(startLine - 1, endLine).join("\n"),
    before: lines.slice(from, startLine - 1).join("\n"),
    after: lines.slice(endLine, to).join("\n"),
  };
}

const splitLines = (text: string) => (text === "" ? [] : text.split("\n"));

/** Every 0-based index where `needle` starts in `lines`. */
function occurrences(lines: ReadonlyArray<string>, needle: ReadonlyArray<string>): number[] {
  if (needle.length === 0) return [];
  const found: number[] = [];
  for (let start = 0; start + needle.length <= lines.length; start++) {
    let matches = true;
    for (let offset = 0; offset < needle.length; offset++) {
      if (lines[start + offset] !== needle[offset]) {
        matches = false;
        break;
      }
    }
    if (matches) found.push(start);
  }
  return found;
}

/**
 * Where a correction sits in the file as it is now. `placed` is where it was or where its original
 * and context now are, `moved` asks the author to look again, and `unplaced` keeps the old range
 * only as a hint.
 */
export type Placement =
  | {
      readonly status: "placed" | "moved";
      readonly startLine: number;
      readonly endLine: number;
      readonly original: string;
    }
  | {
      readonly status: "unplaced";
      readonly startLine: number;
      readonly endLine: number;
      readonly original: string | null;
    };

/**
 * The four steps of plan section 7.4, in order: same content hash, original with context found
 * once, original alone found once or nearest the old line, and otherwise unplaced.
 *
 * @param original from the local cache or from Git, null when neither has it
 */
export function placeCorrection(input: {
  readonly lines: ReadonlyArray<string>;
  readonly contentHash: string;
  readonly file: Pick<DraftFile, "contentHash">;
  readonly correction: Pick<Correction, "startLine" | "endLine">;
  readonly original: OriginalCode | null;
}): Placement {
  const { lines, correction, original } = input;
  const length = correction.endLine - correction.startLine + 1;
  const inRange = correction.endLine <= lines.length;
  if (input.contentHash === input.file.contentHash && inRange) {
    return {
      status: "placed",
      startLine: correction.startLine,
      endLine: correction.endLine,
      original: lines.slice(correction.startLine - 1, correction.endLine).join("\n"),
    };
  }
  if (original === null) {
    return { status: "unplaced", ...rangeOf(correction), original: null };
  }
  const code = original.code.split("\n");
  const before = splitLines(original.before);
  const withContext = [...before, ...code, ...splitLines(original.after)];
  const exact = occurrences(lines, withContext);
  if (exact.length === 1) {
    const startLine = exact[0]! + before.length + 1;
    return {
      status: "placed",
      startLine,
      endLine: startLine + length - 1,
      original: original.code,
    };
  }
  const alone = occurrences(lines, code);
  const nearest = nearestTo(alone, correction.startLine - 1);
  if (nearest !== null) {
    return {
      status: "moved",
      startLine: nearest + 1,
      endLine: nearest + code.length,
      original: original.code,
    };
  }
  return { status: "unplaced", ...rangeOf(correction), original: original.code };
}

const rangeOf = (correction: Pick<Correction, "startLine" | "endLine">) => ({
  startLine: correction.startLine,
  endLine: correction.endLine,
});

/** The one index closest to `target`, or null when there is none or two tie. */
function nearestTo(indexes: ReadonlyArray<number>, target: number): number | null {
  let best: number | null = null;
  let tied = false;
  for (const index of indexes) {
    if (best === null || Math.abs(index - target) < Math.abs(best - target)) {
      best = index;
      tied = false;
    } else if (Math.abs(index - target) === Math.abs(best - target)) {
      tied = true;
    }
  }
  return tied ? null : best;
}

/** SHA-256 of `text` as lowercase hex. */
export async function contentHashOf(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** A fence one backtick longer than any run inside, so code holding ``` can't close it early. */
export function fenced(code: string, language = ""): string {
  const longest = Math.max(0, ...Array.from(code.matchAll(/`+/g), (match) => match[0].length));
  const fence = "`".repeat(Math.max(3, longest + 1));
  return `${fence}${language}\n${code.replace(/\n+$/, "")}\n${fence}`;
}

/** One correction, placed on the machine that delivers it. */
export interface ReviewItem {
  readonly path: string;
  readonly correction: Correction;
  readonly placement: Placement;
}

const rangeLabel = (startLine: number, endLine: number) =>
  startLine === endLine ? `line ${startLine}` : `lines ${startLine} to ${endLine}`;

function itemText(item: ReviewItem, index: number): string {
  const { correction, placement } = item;
  const action = correction.kind === "delete" ? "Delete" : "Replace";
  const where = `${item.path}, ${rangeLabel(placement.startLine, placement.endLine)}`;
  const parts = [`### ${index + 1}. ${action} in ${where}`];
  if (placement.status === "unplaced") {
    parts.push(
      "Not located: the file changed and this machine could not find the original code. The range is where it was. Find the spot yourself.",
    );
  } else if (placement.status === "moved") {
    parts.push("The file changed since this was written. The range is where the code is now.");
  }
  if (placement.original !== null) parts.push("Original code:", fenced(placement.original));
  if (correction.note.trim() !== "") parts.push(`Note: ${correction.note.trim()}`);
  if (correction.mockup !== null && correction.mockup.trim() !== "") {
    parts.push("Replace it with code like this:", fenced(correction.mockup));
  }
  return parts.join("\n\n");
}

/** The one prompt a review becomes: every correction with its file, lines, original and change. */
export function reviewPrompt(items: ReadonlyArray<ReviewItem>): string {
  const count = items.length === 1 ? "1 correction" : `${items.length} corrections`;
  return [
    `I reviewed your changes and left ${count}. Make each one, then tell me what you changed. The files on disk are as you left them.`,
    ...items.map(itemText),
  ].join("\n\n");
}

/** A file's lines, without line endings, so CRLF and LF files compare alike. */
export const linesOf = (text: string): ReadonlyArray<string> => text.split(/\r?\n/);

/** One correction as `POST /api/conditoris/review/place` found it on this machine. */
export const PlacementView = Schema.Struct({
  id: Schema.String,
  status: Schema.Literals(["placed", "moved", "unplaced"]),
  startLine: Schema.Number,
  endLine: Schema.Number,
  original: Schema.NullOr(Schema.String),
});
export type PlacementView = typeof PlacementView.Type;

export const PlacedFileView = Schema.Struct({
  path: Schema.String,
  /** False when this machine has no such file in the folder: the notes show without code. */
  available: Schema.Boolean,
  corrections: Schema.Array(PlacementView),
});
export type PlacedFileView = typeof PlacedFileView.Type;

export const PlaceRequest = Schema.Struct({
  folder: Schema.String,
  sessionId: Schema.String,
  files: Schema.Array(DraftFile),
});
export type PlaceRequest = typeof PlaceRequest.Type;

export const CachedOriginal = Schema.Struct({
  id: Schema.String,
  code: Schema.String,
  before: Schema.String,
  after: Schema.String,
});
export type CachedOriginal = typeof CachedOriginal.Type;

/** `POST /api/conditoris/review/cache`: keep these corrections' originals and add new ones. */
export const CacheRequest = Schema.Struct({
  sessionId: Schema.String,
  keep: Schema.Array(Schema.String),
  add: Schema.Array(CachedOriginal),
});
export type CacheRequest = typeof CacheRequest.Type;
