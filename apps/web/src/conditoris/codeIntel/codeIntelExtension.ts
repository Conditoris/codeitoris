import type { HoverAnswer } from "@conditoris/client/codeIntel";
import { type EditorState, type Extension, StateEffect, StateField } from "@codemirror/state";
import { EditorView, hoverTooltip, keymap, showTooltip, type Tooltip } from "@codemirror/view";

/** The identifier at a spot in the file. Lines and columns are 1-based. */
export interface CodeSpot {
  readonly line: number;
  readonly column: number;
  readonly word: string;
}

export interface CodeIntelHandlers {
  readonly describe: (spot: CodeSpot) => Promise<HoverAnswer | null>;
  readonly goToDefinition: (spot: CodeSpot) => void;
  readonly findReferences: (spot: CodeSpot) => void;
  /** The document changed, so answers about its old text are stale. */
  readonly changed: () => void;
}

const IDENTIFIER = /^[\p{L}_$][\p{L}\p{N}_$]*$/u;

export function spotAt(state: EditorState, pos: number): CodeSpot | null {
  const range = state.wordAt(pos);
  if (range === null) return null;
  const word = state.sliceDoc(range.from, range.to);
  if (!IDENTIFIER.test(word)) return null;
  const line = state.doc.lineAt(range.from);
  return { line: line.number, column: range.from - line.from + 1, word };
}

/** The pill that marks an answer found by name only. */
function approximateMarker(reason: string | null): HTMLElement {
  const marker = document.createElement("span");
  marker.className = "cv-approx";
  marker.textContent = "Approximate";
  marker.title = reason ?? "Found by name, without a language server.";
  return marker;
}

/** Markdown prose as a reader sees it: a link's text without its target, no emphasis marks. */
export const plainText = (markdown: string) =>
  markdown
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/(\*\*|__)(.+?)\1/g, "$2");

/**
 * Hover text as plain DOM: fenced blocks become `pre`, the rest paragraphs. Never HTML, since a
 * language server's markdown can carry anything a source comment holds.
 */
function renderDoc(answer: HoverAnswer): HTMLElement {
  const box = document.createElement("div");
  box.className = "cv-doc";
  if (answer.tier === "approximate") {
    const heading = document.createElement("div");
    heading.className = "cv-doc-heading";
    heading.append(approximateMarker(answer.reason));
    box.append(heading);
  }
  const parts = (answer.markdown ?? "").split(/```[\w-]*\n?/);
  parts.forEach((part, index) => {
    const text = part.trim();
    if (text === "") return;
    const code = index % 2 === 1;
    const element = document.createElement(code ? "pre" : "p");
    element.textContent = code ? text : plainText(text);
    box.append(element);
  });
  if (answer.markdown === null) {
    const empty = document.createElement("p");
    empty.textContent = answer.reason ?? "Nothing is known about this name.";
    box.append(empty);
  }
  return box;
}

const setQuickDoc = StateEffect.define<Tooltip | null>();

// Quick documentation from the keyboard, shown at the cursor until the cursor moves.
const quickDoc = StateField.define<Tooltip | null>({
  create: () => null,
  update(value, transaction) {
    for (const effect of transaction.effects) if (effect.is(setQuickDoc)) return effect.value;
    return transaction.selection === undefined && !transaction.docChanged ? value : null;
  },
  provide: (field) => showTooltip.from(field),
});

/**
 * Go to declaration (Ctrl+B or Ctrl+click), quick documentation (Ctrl+Q, F1 on macOS, or hover)
 * and find usages (Alt+F7), as IntelliJ binds them. `Mod` is Cmd on macOS.
 */
export function codeIntel(handlersNow: () => CodeIntelHandlers | null): Extension {
  const at = (view: EditorView, pos: number) => {
    const spot = spotAt(view.state, pos);
    const run = handlersNow();
    return spot === null || run === null ? null : { spot, run };
  };
  const atCursor = (view: EditorView) => at(view, view.state.selection.main.head);

  const showQuickDoc = (view: EditorView) => {
    const found = atCursor(view);
    if (found === null) return false;
    const pos = view.state.selection.main.head;
    void found.run.describe(found.spot).then((answer) => {
      if (answer === null || view.state.selection.main.head !== pos) return;
      view.dispatch({
        effects: setQuickDoc.of({
          pos,
          above: true,
          create: () => {
            const dom = renderDoc(answer);
            dom.setAttribute("role", "tooltip");
            return { dom, className: "cv-quick-doc" };
          },
        }),
      });
    });
    return true;
  };

  return [
    quickDoc,
    EditorView.updateListener.of((update) => {
      if (update.docChanged) handlersNow()?.changed();
    }),
    hoverTooltip(
      async (view, pos) => {
        const found = at(view, pos);
        if (found === null) return null;
        const answer = await found.run.describe(found.spot);
        if (answer === null || (answer.markdown === null && answer.tier === "exact")) return null;
        const range = view.state.wordAt(pos)!;
        return {
          pos: range.from,
          end: range.to,
          above: true,
          create: () => ({ dom: renderDoc(answer) }),
        };
      },
      { hoverTime: 450 },
    ),
    keymap.of([
      {
        key: "Mod-b",
        run: (view) => {
          const found = atCursor(view);
          if (found === null) return false;
          found.run.goToDefinition(found.spot);
          return true;
        },
      },
      { key: "Ctrl-q", mac: "F1", run: showQuickDoc },
      {
        key: "Alt-F7",
        run: (view) => {
          const found = atCursor(view);
          if (found === null) return false;
          found.run.findReferences(found.spot);
          return true;
        },
      },
      {
        key: "Escape",
        run: (view) => {
          if (view.state.field(quickDoc) === null) return false;
          view.dispatch({ effects: setQuickDoc.of(null) });
          return true;
        },
      },
    ]),
    EditorView.domEventHandlers({
      mousedown(event, view) {
        if (event.button !== 0 || !(event.ctrlKey || event.metaKey)) return false;
        const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
        if (pos === null) return false;
        const found = at(view, pos);
        if (found === null) return false;
        event.preventDefault();
        found.run.goToDefinition(found.spot);
        return true;
      },
    }),
  ];
}
