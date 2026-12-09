export type IdeAction =
  | "searchEverywhere"
  | "goToFile"
  | "recentFiles"
  | "toggleTree"
  | "toggleTerminal"
  | "hideActiveToolWindow"
  | "hideAllToolWindows"
  | "closeTab"
  | "previousTab"
  | "nextTab"
  | "focusEditor"
  | "focusNavigationBar";

/** Which side a shortcut goes to when IntelliJ's meaning and another one meet on the page. */
export type Winner = "page" | "upstream" | "browser";

export interface IdeBinding {
  readonly action: IdeAction | null;
  /** IntelliJ's name for it, as its keymap lists it. */
  readonly intellij: string;
  /** As written on Windows and Linux. macOS takes Cmd where this says Ctrl. */
  readonly shortcut: string;
  readonly ctrl?: boolean;
  readonly shift?: boolean;
  readonly alt?: boolean;
  /** `KeyboardEvent.key`. Absent for the double Shift. */
  readonly key?: string;
  /** What else wants the same keys, and who gets them inside the IDE page. */
  readonly collision: { readonly with: string; readonly winner: Winner } | null;
}

/**
 * IntelliJ's default keymap, where the page has a matching action, plus the ones it will have
 * once code intelligence lands. The keymap applies inside the IDE page only. Each binding says
 * what it collides with, upstream's keybindings or the browser's, and which side wins.
 */
export const IDE_KEYMAP: ReadonlyArray<IdeBinding> = [
  {
    action: "searchEverywhere",
    intellij: "Search Everywhere",
    shortcut: "Shift Shift",
    collision: null,
  },
  {
    action: "goToFile",
    intellij: "Go to File",
    shortcut: "Ctrl+Shift+N",
    ctrl: true,
    shift: true,
    key: "n",
    collision: {
      with: "upstream's new local chat; in a browser, a new incognito window, which a page cannot block",
      winner: "page",
    },
  },
  {
    action: "recentFiles",
    intellij: "Recent Files",
    shortcut: "Ctrl+E",
    ctrl: true,
    key: "e",
    collision: { with: "the browser's address bar search", winner: "page" },
  },
  {
    action: "toggleTree",
    intellij: "Project tool window",
    shortcut: "Alt+1",
    alt: true,
    key: "1",
    collision: null,
  },
  {
    action: "toggleTerminal",
    intellij: "Terminal tool window",
    shortcut: "Alt+F12",
    alt: true,
    key: "F12",
    collision: null,
  },
  {
    action: "hideActiveToolWindow",
    intellij: "Hide Active Tool Window",
    shortcut: "Shift+Escape",
    shift: true,
    key: "Escape",
    collision: null,
  },
  {
    action: "hideAllToolWindows",
    intellij: "Hide All Tool Windows",
    shortcut: "Ctrl+Shift+F12",
    ctrl: true,
    shift: true,
    key: "F12",
    collision: null,
  },
  {
    action: "closeTab",
    intellij: "Close Tab",
    shortcut: "Ctrl+F4",
    ctrl: true,
    key: "F4",
    collision: { with: "the browser closing its tab, which a page cannot block", winner: "page" },
  },
  {
    action: "previousTab",
    intellij: "Select Previous Tab",
    shortcut: "Alt+Left",
    alt: true,
    key: "ArrowLeft",
    collision: { with: "the browser going back", winner: "page" },
  },
  {
    action: "nextTab",
    intellij: "Select Next Tab",
    shortcut: "Alt+Right",
    alt: true,
    key: "ArrowRight",
    collision: { with: "the browser going forward", winner: "page" },
  },
  {
    action: "focusEditor",
    intellij: "Focus Editor",
    shortcut: "Escape",
    key: "Escape",
    collision: {
      with: "closing menus and dialogs; it moves focus only from the session list or the tree",
      winner: "upstream",
    },
  },
  {
    action: "focusNavigationBar",
    intellij: "Jump to Navigation Bar",
    shortcut: "Alt+Home",
    alt: true,
    key: "Home",
    collision: { with: "the browser's home page", winner: "page" },
  },
  {
    action: null,
    intellij: "Go to Declaration",
    shortcut: "Ctrl+B",
    collision: {
      with: "upstream's sidebar toggle. Upstream keeps it until go-to-definition exists",
      winner: "upstream",
    },
  },
  {
    action: null,
    intellij: "Find Usages",
    shortcut: "Alt+F7",
    collision: null,
  },
  {
    action: null,
    intellij: "Go to Class",
    shortcut: "Ctrl+N",
    collision: {
      with: "upstream's new chat. Upstream keeps it until the symbol index exists",
      winner: "upstream",
    },
  },
  {
    action: null,
    intellij: "Find in Path",
    shortcut: "Ctrl+Shift+F",
    collision: { with: "upstream's project search, which does the same", winner: "upstream" },
  },
  {
    action: null,
    intellij: "Commit",
    shortcut: "Ctrl+K",
    collision: {
      with: "upstream's command palette. Codeitoris has no commit, agents commit",
      winner: "upstream",
    },
  },
  {
    action: null,
    intellij: "Switcher",
    shortcut: "Ctrl+Tab",
    collision: { with: "the browser and the system switching tabs", winner: "browser" },
  },
];

interface KeyInput {
  readonly key: string;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
}

/** The page action for a key press, or null. `mac` reads Cmd as IntelliJ's Ctrl. */
export function actionFor(event: KeyInput, mac: boolean): IdeAction | null {
  const ctrl = mac ? event.metaKey : event.ctrlKey;
  const binding = IDE_KEYMAP.find(
    (candidate) =>
      candidate.action !== null &&
      candidate.key !== undefined &&
      candidate.key.toLowerCase() === event.key.toLowerCase() &&
      (candidate.ctrl ?? false) === ctrl &&
      (candidate.shift ?? false) === event.shiftKey &&
      (candidate.alt ?? false) === event.altKey,
  );
  return binding?.action ?? null;
}

const DOUBLE_SHIFT_MS = 350;

/** Detects Shift pressed twice on its own, IntelliJ's Search Everywhere. */
export function createDoubleShift(now: () => number = () => performance.now()) {
  let lastShiftAt: number | null = null;
  return (event: KeyInput & { readonly repeat?: boolean }): boolean => {
    if (event.key !== "Shift" || event.repeat === true) {
      lastShiftAt = null;
      return false;
    }
    if (event.ctrlKey || event.metaKey || event.altKey) {
      lastShiftAt = null;
      return false;
    }
    const at = now();
    const double = lastShiftAt !== null && at - lastShiftAt <= DOUBLE_SHIFT_MS;
    lastShiftAt = double ? null : at;
    return double;
  };
}
