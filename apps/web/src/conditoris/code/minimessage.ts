/**
 * Enough of MiniMessage to show a lang string the way the game would: colours, gradients and
 * decorations. Placeholders stay as visible tokens, and click, hover and insertion events show as
 * a marker without behaviour.
 */

export interface MiniStyle {
  readonly color: string | null;
  readonly bold: boolean;
  readonly italic: boolean;
  readonly underlined: boolean;
  readonly strikethrough: boolean;
  readonly obfuscated: boolean;
}

export interface MiniSpan {
  readonly text: string;
  readonly style: MiniStyle;
  /** `placeholder` for a token the game fills in, `event` for a click, hover or insertion marker. */
  readonly kind: "text" | "placeholder" | "event";
}

const PLAIN: MiniStyle = {
  color: null,
  bold: false,
  italic: false,
  underlined: false,
  strikethrough: false,
  obfuscated: false,
};

const NAMED_COLORS: Readonly<Record<string, string>> = {
  black: "#000000",
  dark_blue: "#0000aa",
  dark_green: "#00aa00",
  dark_aqua: "#00aaaa",
  dark_red: "#aa0000",
  dark_purple: "#aa00aa",
  gold: "#ffaa00",
  gray: "#aaaaaa",
  grey: "#aaaaaa",
  dark_gray: "#555555",
  dark_grey: "#555555",
  blue: "#5555ff",
  green: "#55ff55",
  aqua: "#55ffff",
  red: "#ff5555",
  light_purple: "#ff55ff",
  yellow: "#ffff55",
  white: "#ffffff",
};

const DECORATIONS: Readonly<Record<string, keyof Omit<MiniStyle, "color">>> = {
  bold: "bold",
  b: "bold",
  italic: "italic",
  i: "italic",
  em: "italic",
  underlined: "underlined",
  u: "underlined",
  strikethrough: "strikethrough",
  st: "strikethrough",
  obfuscated: "obfuscated",
  obf: "obfuscated",
};

const EVENTS = new Set(["click", "hover", "insert", "insertion"]);
const STYLE_ONLY = new Set(["font", "shadow", "pride"]);
const NEWLINE = new Set(["newline", "br"]);

/** A tag as written, `<...>` or `</...>`, or a `{0}` or `%name%` placeholder. */
export const TAG_PATTERN = /\\<|<\/?[!#a-z_][^<>\n]*>|\{\d+\}|%[a-z0-9_.-]+%/gi;

function colorOf(value: string): string | null {
  const name = value.toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(name)) return name;
  return NAMED_COLORS[name] ?? null;
}

type ColorSource =
  | { readonly kind: "plain" }
  | { readonly kind: "color"; readonly value: string }
  | { readonly kind: "gradient"; readonly id: number };

interface Frame {
  readonly name: string;
  readonly style: MiniStyle;
  readonly source: ColorSource;
}

interface Atom {
  readonly text: string;
  readonly style: MiniStyle;
  readonly source: ColorSource;
  readonly kind: MiniSpan["kind"];
}

interface Gradient {
  readonly colors: ReadonlyArray<string> | "rainbow";
  length: number;
}

/** The tag's name and arguments, split on `:` outside quotes. */
function partsOf(body: string): string[] {
  const parts: string[] = [];
  let current = "";
  let quote: string | null = null;
  for (const char of body) {
    if (quote !== null) {
      if (char === quote) quote = null;
      else current += char;
    } else if (char === "'" || char === '"') {
      quote = char;
    } else if (char === ":") {
      parts.push(current);
      current = "";
    } else {
      current += char;
    }
  }
  parts.push(current);
  return parts;
}

/** Splits a MiniMessage string into spans with the style each would show in game. */
export function parseMiniMessage(input: string): MiniSpan[] {
  const atoms: Atom[] = [];
  const gradients: Gradient[] = [];
  const stack: Frame[] = [];
  const top = (): Frame => stack.at(-1) ?? { name: "", style: PLAIN, source: { kind: "plain" } };
  const emit = (text: string, kind: MiniSpan["kind"] = "text") => {
    if (text === "") return;
    const frame = top();
    atoms.push({ text, style: frame.style, source: frame.source, kind });
    if (frame.source.kind === "gradient") gradients[frame.source.id]!.length += text.length;
  };
  const open = (name: string, style: MiniStyle, source: ColorSource) =>
    stack.push({ name, style, source });
  const close = (name: string) => {
    const index = stack.findLastIndex((frame) => frame.name === name);
    if (index !== -1) stack.length = index;
  };

  let last = 0;
  for (const match of input.matchAll(TAG_PATTERN)) {
    emit(input.slice(last, match.index));
    last = match.index + match[0].length;
    const raw = match[0];
    if (raw === "\\<") {
      emit("<");
      continue;
    }
    if (!raw.startsWith("<")) {
      emit(raw, "placeholder");
      continue;
    }
    const closing = raw.startsWith("</");
    const body = raw.slice(closing ? 2 : 1, -1).replace(/\/$/, "");
    const [rawName = "", ...args] = partsOf(body);
    const negated = rawName.startsWith("!");
    const name = (negated ? rawName.slice(1) : rawName).toLowerCase();
    const frame = top();

    if (closing) {
      close(colorOf(name) === null ? name : "color");
      continue;
    }
    if (name === "reset") {
      stack.length = 0;
      continue;
    }
    if (NEWLINE.has(name)) {
      emit("\n");
      continue;
    }
    const decoration = DECORATIONS[name];
    if (decoration !== undefined) {
      open(name, { ...frame.style, [decoration]: !negated }, frame.source);
      continue;
    }
    const direct = colorOf(name);
    const named =
      name === "color" || name === "colour" || name === "c" ? colorOf(args[0] ?? "") : direct;
    if (named !== null) {
      open(
        direct === null ? name : "color",
        { ...frame.style, color: named },
        {
          kind: "color",
          value: named,
        },
      );
      continue;
    }
    if (name === "gradient" || name === "rainbow" || name === "transition") {
      const stops = args.map(colorOf).filter((color): color is string => color !== null);
      const colors =
        name === "rainbow" ? "rainbow" : stops.length >= 2 ? stops : ["#ffffff", "#000000"];
      if (name === "transition") {
        open(
          name,
          { ...frame.style, color: stops[0] ?? null },
          {
            kind: "color",
            value: stops[0] ?? "#ffffff",
          },
        );
        continue;
      }
      gradients.push({ colors, length: 0 });
      open(name, frame.style, { kind: "gradient", id: gradients.length - 1 });
      continue;
    }
    if (EVENTS.has(name)) {
      emit(name, "event");
      open(name, frame.style, frame.source);
      continue;
    }
    if (STYLE_ONLY.has(name)) {
      open(name, frame.style, frame.source);
      continue;
    }
    // Translation keys, selectors and any unknown tag are filled in by the game.
    emit(raw, "placeholder");
  }
  emit(input.slice(last));
  return colorize(atoms, gradients);
}

const hex = (value: number) =>
  Math.round(Math.min(255, Math.max(0, value)))
    .toString(16)
    .padStart(2, "0");

function mix(from: string, to: string, share: number): string {
  const channel = (color: string, at: number) => Number.parseInt(color.slice(at, at + 2), 16);
  return `#${[1, 3, 5].map((at) => hex(channel(from, at) + (channel(to, at) - channel(from, at)) * share)).join("")}`;
}

function hueColor(hue: number): string {
  const channel = (offset: number) => {
    const k = (offset + hue / 60) % 6;
    return 255 * (1 - Math.max(0, Math.min(k, 4 - k, 1)));
  };
  return `#${hex(channel(5))}${hex(channel(3))}${hex(channel(1))}`;
}

function gradientAt(gradient: Gradient, index: number): string {
  if (gradient.colors === "rainbow") return hueColor((index / Math.max(1, gradient.length)) * 360);
  const colors = gradient.colors;
  const position = gradient.length <= 1 ? 0 : (index / (gradient.length - 1)) * (colors.length - 1);
  const segment = Math.min(colors.length - 2, Math.floor(position));
  return mix(colors[segment]!, colors[segment + 1]!, position - segment);
}

function colorize(atoms: ReadonlyArray<Atom>, gradients: ReadonlyArray<Gradient>): MiniSpan[] {
  const spans: MiniSpan[] = [];
  const used = gradients.map(() => 0);
  for (const atom of atoms) {
    if (atom.source.kind !== "gradient") {
      spans.push({ text: atom.text, style: atom.style, kind: atom.kind });
      continue;
    }
    const id = atom.source.id;
    if (atom.kind !== "text") {
      const color = gradientAt(gradients[id]!, used[id]!);
      used[id]! += atom.text.length;
      spans.push({ text: atom.text, style: { ...atom.style, color }, kind: atom.kind });
      continue;
    }
    for (const char of atom.text) {
      const color = gradientAt(gradients[id]!, used[id]!);
      used[id]! += char.length;
      spans.push({ text: char, style: { ...atom.style, color }, kind: atom.kind });
    }
  }
  return spans;
}

/**
 * The string value on one line of a lang file, or null for a line with none: `key: value`,
 * `key: "value"`, `key=value` and `"key": "value"`.
 */
export function langStringOn(line: string): string | null {
  const match = /^\s*(?:-\s+|"(?:[^"\\]|\\.)*"\s*:\s*|[^:=#\s][^:=]*?\s*[:=]\s*)(.*)$/.exec(line);
  const value = match?.[1]?.trim().replace(/,$/, "") ?? "";
  if (value === "" || value === "|" || value === ">" || value.startsWith("#")) return null;
  const quoted = /^(["'])(.*)\1$/.exec(value);
  const text = quoted === null ? value : quoted[2]!.replace(/\\(["'\\])/g, "$1");
  return /<[^<>]+>|\{\d+\}|%[a-z0-9_.-]+%/i.test(text) ? text : null;
}
