/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import {
  Compartment,
  EditorState,
  type Extension,
  Annotation,
  RangeSetBuilder,
  StateEffect,
  StateField,
} from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  EditorView,
  keymap,
  lineNumbers,
  MatchDecorator,
  ViewPlugin,
  type ViewUpdate,
  WidgetType,
  drawSelection,
  highlightActiveLine,
} from "@codemirror/view";
import { unifiedMergeView } from "@codemirror/merge";
import { tags } from "@lezer/highlight";
import { useEffect, useLayoutEffect, useRef } from "react";

import "./codeView.css";
import { codeIntel, type CodeIntelHandlers } from "../codeIntel/codeIntelExtension";
import { isLangFile, languageOf } from "./languages";
import { TAG_PATTERN } from "./minimessage";

/** A correction drawn in the file: its lines struck through and its note and code below them. */
export interface CodeMark {
  readonly id: string;
  readonly kind: "replace" | "delete";
  readonly startLine: number;
  readonly endLine: number;
  readonly moved: boolean;
  readonly note: string;
  readonly mockup: string | null;
}

export interface LineRange {
  readonly startLine: number;
  readonly endLine: number;
}

export interface CodeViewProps {
  readonly path: string;
  readonly text: string;
  readonly marks: ReadonlyArray<CodeMark>;
  /** A line to scroll to and select. A new `nonce` asks again for the same line. */
  readonly reveal: { readonly line: number; readonly nonce: number } | null;
  /** Null hides the correction actions, as for a file shown only in part. */
  readonly onCorrect: ((range: LineRange) => void) | null;
  readonly onEdit: (id: string) => void;
  readonly onRemove: (id: string) => void;
  readonly onSelection: (range: LineRange) => void;
  readonly onCursorLine: (text: string) => void;
  /** The file as the last commit has it. Set, the view shows the change against it. */
  readonly original: string | null;
  /** Go-to-definition, hover and find references. Null turns them off. */
  readonly intel: CodeIntelHandlers | null;
  /** Called with the whole text after each edit. Null keeps the view read-only. */
  readonly onChange?: ((text: string) => void) | null;
  /** Ctrl+S or Cmd+S in an editable view. */
  readonly onSave?: (() => void) | null;
}

// Marks the view's own copy of `text`, so a file changing on disk is not reported as an edit.
const fromProps = Annotation.define<true>();

const editing = (editable: boolean): Extension =>
  editable
    ? [history(), keymap.of([...defaultKeymap, ...historyKeymap, indentWithTab])]
    : [EditorState.readOnly.of(true)];

const highlight = HighlightStyle.define([
  {
    tag: [tags.keyword, tags.modifier, tags.operatorKeyword, tags.controlKeyword],
    class: "cm-tok-keyword",
  },
  { tag: [tags.string, tags.special(tags.string), tags.regexp], class: "cm-tok-string" },
  {
    tag: [tags.comment, tags.lineComment, tags.blockComment, tags.docComment],
    class: "cm-tok-comment",
  },
  { tag: [tags.number, tags.bool, tags.null, tags.atom], class: "cm-tok-number" },
  { tag: [tags.typeName, tags.className, tags.namespace], class: "cm-tok-type" },
  {
    tag: [tags.definition(tags.variableName), tags.function(tags.variableName)],
    class: "cm-tok-function",
  },
  { tag: [tags.propertyName, tags.attributeName, tags.meta], class: "cm-tok-property" },
]);

const setMarks = StateEffect.define<ReadonlyArray<CodeMark>>();

interface Handlers {
  readonly onEdit: (id: string) => void;
  readonly onRemove: (id: string) => void;
}

const rangeLabel = (mark: CodeMark) =>
  mark.startLine === mark.endLine
    ? `line ${mark.startLine}`
    : `lines ${mark.startLine} to ${mark.endLine}`;

class CorrectionWidget extends WidgetType {
  constructor(
    readonly mark: CodeMark,
    readonly handlers: { readonly current: Handlers },
  ) {
    super();
  }

  override eq(other: CorrectionWidget) {
    const a = this.mark;
    const b = other.mark;
    return (
      a.id === b.id &&
      a.startLine === b.startLine &&
      a.endLine === b.endLine &&
      a.moved === b.moved &&
      a.note === b.note &&
      a.mockup === b.mockup &&
      a.kind === b.kind
    );
  }

  override toDOM() {
    const { mark } = this;
    const box = document.createElement("div");
    box.className = "cm-correction";
    box.setAttribute("role", "note");
    const heading = document.createElement("div");
    heading.className = "cm-correction-heading";
    heading.textContent = `${mark.kind === "delete" ? "Delete" : "Your correction"}, ${rangeLabel(mark)}`;
    if (mark.moved) {
      const moved = document.createElement("span");
      moved.className = "cm-correction-moved";
      moved.textContent = "Moved";
      moved.title =
        "The file changed since you wrote this. Check it still sits on the right lines.";
      heading.append(moved);
    }
    box.append(heading);
    if (mark.note.trim() !== "") {
      const note = document.createElement("p");
      note.className = "cm-correction-note";
      note.textContent = mark.note;
      box.append(note);
    }
    if (mark.mockup !== null) {
      const code = document.createElement("pre");
      code.className = "cm-correction-code";
      code.textContent = mark.mockup;
      box.append(code);
    }
    const actions = document.createElement("div");
    actions.className = "cm-correction-actions";
    for (const [label, run] of [
      ["Edit", () => this.handlers.current.onEdit(mark.id)],
      ["Remove", () => this.handlers.current.onRemove(mark.id)],
    ] as const) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = label;
      button.setAttribute("aria-label", `${label} the correction on ${rangeLabel(mark)}`);
      button.addEventListener("click", run);
      actions.append(button);
    }
    box.append(actions);
    return box;
  }

  override ignoreEvent() {
    return true;
  }
}

const corrected = Decoration.line({ class: "cm-corrected" });

function decorationsFor(
  state: EditorState,
  marks: ReadonlyArray<CodeMark>,
  handlers: { readonly current: Handlers },
): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  const lines = state.doc.lines;
  const sorted = marks
    .filter((mark) => mark.startLine >= 1 && mark.endLine <= lines)
    .toSorted((a, b) => a.startLine - b.startLine || a.endLine - b.endLine);
  // Line decorations and widgets go in document order, so each mark's lines are added before
  // the widget at the end of its last line.
  const entries: Array<{ from: number; to: number; deco: Decoration }> = [];
  for (const mark of sorted) {
    for (let line = mark.startLine; line <= mark.endLine; line++) {
      const at = state.doc.line(line).from;
      entries.push({ from: at, to: at, deco: corrected });
    }
    const end = state.doc.line(mark.endLine).to;
    entries.push({
      from: end,
      to: end,
      deco: Decoration.widget({
        widget: new CorrectionWidget(mark, handlers),
        block: true,
        side: 1,
      }),
    });
  }
  entries.sort((a, b) => a.from - b.from || a.deco.startSide - b.deco.startSide);
  for (const entry of entries) builder.add(entry.from, entry.to, entry.deco);
  return builder.finish();
}

const marksField = (handlers: { readonly current: Handlers }) =>
  StateField.define<{ marks: ReadonlyArray<CodeMark>; decorations: DecorationSet }>({
    create: () => ({ marks: [], decorations: Decoration.none }),
    update(value, transaction) {
      let marks = value.marks;
      for (const effect of transaction.effects) if (effect.is(setMarks)) marks = effect.value;
      if (marks === value.marks && !transaction.docChanged) return value;
      return { marks, decorations: decorationsFor(transaction.state, marks, handlers) };
    },
    provide: (field) => EditorView.decorations.from(field, (value) => value.decorations),
  });

const miniMessageTags = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    readonly matcher = new MatchDecorator({
      regexp: TAG_PATTERN,
      decoration: (match) =>
        Decoration.mark({
          class: match[0].startsWith("<") ? "cm-mm-tag" : "cm-mm-placeholder",
        }),
    });

    constructor(view: EditorView) {
      this.decorations = this.matcher.createDeco(view);
    }

    update(update: ViewUpdate) {
      this.decorations = this.matcher.updateDeco(update, this.decorations);
    }
  },
  { decorations: (plugin) => plugin.decorations },
);

const diffAgainst = (original: string | null): Extension =>
  original === null
    ? []
    : unifiedMergeView({
        original,
        mergeControls: false,
        gutter: true,
        syntaxHighlightDeletions: false,
      });

const linesOfSelection = (state: EditorState): LineRange => {
  const range = state.selection.main;
  const start = state.doc.lineAt(range.from);
  // A selection that ends at the very start of a line does not include that line.
  const endAt =
    range.to > range.from && state.doc.lineAt(range.to).from === range.to ? range.to - 1 : range.to;
  return { startLine: start.number, endLine: state.doc.lineAt(endAt).number };
};

/**
 * The file view: CodeMirror with the file's highlighting, its corrections drawn in place, and
 * MiniMessage tags marked in lang files. Read-only unless `onChange` is set; the caller saves.
 */
export default function CodeView(props: CodeViewProps) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const language = useRef(new Compartment());
  const diff = useRef(new Compartment());
  const editable = useRef(new Compartment());
  const latest = useRef(props);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- CodeMirror calls back long after render, so it reads the newest props through this ref.
  useLayoutEffect(() => {
    latest.current = props;
  });
  const handlers = useRef<Handlers>({
    onEdit: (id) => latest.current.onEdit(id),
    onRemove: (id) => latest.current.onRemove(id),
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- CodeMirror owns its DOM; React creates it once per file and destroys it on unmount.
  useEffect(() => {
    if (host.current === null) return;
    const extensions: Extension[] = [
      lineNumbers(),
      drawSelection(),
      highlightActiveLine(),
      editable.current.of(editing(latest.current.onChange != null)),
      EditorView.contentAttributes.of({ "aria-label": `Contents of ${latest.current.path}` }),
      syntaxHighlighting(highlight),
      language.current.of([]),
      diff.current.of(diffAgainst(latest.current.original)),
      marksField(handlers),
      codeIntel(() => latest.current.intel),
      keymap.of([
        {
          key: "Mod-s",
          preventDefault: true,
          run: () => {
            const save = latest.current.onSave;
            if (save == null || latest.current.onChange == null) return false;
            save();
            return true;
          },
        },
        {
          key: "Alt-Enter",
          run: (editor) => {
            const correct = latest.current.onCorrect;
            if (correct === null) return false;
            correct(linesOfSelection(editor.state));
            return true;
          },
        },
      ]),
      EditorView.updateListener.of((update) => {
        const typed =
          update.docChanged &&
          update.transactions.some((transaction) => transaction.annotation(fromProps) !== true);
        if (typed) latest.current.onChange?.(update.state.doc.toString());
        if (!update.selectionSet && !update.docChanged) return;
        latest.current.onSelection(linesOfSelection(update.state));
        const head = update.state.selection.main.head;
        latest.current.onCursorLine(update.state.doc.lineAt(head).text);
      }),
    ];
    if (isLangFile(latest.current.path)) extensions.push(miniMessageTags);
    const editor = new EditorView({
      parent: host.current,
      state: EditorState.create({ doc: latest.current.text, extensions }),
    });
    view.current = editor;
    let cancelled = false;
    const fileLanguage = languageOf(latest.current.path);
    if (fileLanguage !== null) {
      void fileLanguage.load().then((loaded) => {
        if (!cancelled) editor.dispatch({ effects: language.current.reconfigure(loaded) });
      });
    }
    return () => {
      cancelled = true;
      editor.destroy();
      view.current = null;
    };
  }, []);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the file changes on disk while it is open; the view keeps the selection where it can.
  useEffect(() => {
    const editor = view.current;
    if (editor === null || editor.state.doc.toString() === props.text) return;
    editor.dispatch({
      changes: { from: 0, to: editor.state.doc.length, insert: props.text },
      annotations: fromProps.of(true),
    });
  }, [props.text]);

  const canEdit = props.onChange != null;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- switches CodeMirror between read-only and editable inside its own state.
  useEffect(() => {
    view.current?.dispatch({ effects: editable.current.reconfigure(editing(canEdit)) });
  }, [canEdit]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- shows or hides the change against the last commit inside CodeMirror's own state.
  useEffect(() => {
    view.current?.dispatch({ effects: diff.current.reconfigure(diffAgainst(props.original)) });
  }, [props.original]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- moves CodeMirror to the line the page asked for, once per request.
  useEffect(() => {
    const editor = view.current;
    if (editor === null || props.reveal === null) return;
    const line = editor.state.doc.line(
      Math.min(Math.max(1, props.reveal.line), editor.state.doc.lines),
    );
    editor.dispatch({
      selection: { anchor: line.from },
      effects: EditorView.scrollIntoView(line.from, { y: "center" }),
    });
    editor.focus();
  }, [props.reveal]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- pushes the page's corrections into CodeMirror's own state.
  useEffect(() => {
    view.current?.dispatch({ effects: setMarks.of(props.marks) });
  }, [props.marks]);

  return (
    <div
      ref={host}
      data-code-view=""
      data-claims-mod-b={props.intel === null ? undefined : ""}
      className="flex min-h-0 flex-1 flex-col overflow-hidden"
    />
  );
}
