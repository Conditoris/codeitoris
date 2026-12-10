import * as Schema from "effect/Schema";
import { create } from "zustand";

import {
  createPopoutContainer,
  makeNodesWithThisDocument,
  mirrorDocumentStyles,
  stylesLoaded,
} from "~/threadPopoutStore";

export interface LivePopout {
  /** The live target the window shows. */
  readonly target: string;
  readonly window: Window;
  readonly container: HTMLElement;
  readonly popups: HTMLElement;
  readonly stopMirroringStyles: () => void;
}

/**
 * The TestPilot live view in its own window. Like upstream's thread pop-outs, the window is an empty
 * document this page draws into, so it shares this page's connection. The desktop app lets this
 * page open it through the same `allowThreadPopout` call, so no desktop change is needed.
 */
export const useLivePopoutStore = create<{ readonly popout: LivePopout | null }>(() => ({
  popout: null,
}));

const Bounds = Schema.Struct({
  width: Schema.Number,
  height: Schema.Number,
  left: Schema.Number,
  top: Schema.Number,
});
type Bounds = typeof Bounds.Type;

const BOUNDS_KEY = "codeitoris.testpilot.popout";
const DEFAULT_SIZE = { width: 640, height: 420 };
const MIN_SIZE = { width: 320, height: 240 };
const decodeBounds = Schema.decodeUnknownOption(Schema.fromJsonString(Bounds));

/** The part of the screen a window may use, as `window.screen` gives it. */
export interface ScreenArea {
  readonly availLeft: number;
  readonly availTop: number;
  readonly availWidth: number;
  readonly availHeight: number;
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** Keeps a window on the screen, so one saved on a monitor since unplugged still shows. */
export function fitToScreen(bounds: Bounds, area: ScreenArea): Bounds {
  const width = clamp(bounds.width, MIN_SIZE.width, Math.max(MIN_SIZE.width, area.availWidth));
  const height = clamp(bounds.height, MIN_SIZE.height, Math.max(MIN_SIZE.height, area.availHeight));
  return {
    width,
    height,
    left: clamp(bounds.left, area.availLeft, area.availLeft + Math.max(0, area.availWidth - width)),
    top: clamp(bounds.top, area.availTop, area.availTop + Math.max(0, area.availHeight - height)),
  };
}

function screenArea(): ScreenArea {
  // availLeft and availTop are missing from the DOM typings; Chromium and Electron have them.
  const screen = window.screen as Screen & { availLeft?: number; availTop?: number };
  return {
    availLeft: screen.availLeft ?? 0,
    availTop: screen.availTop ?? 0,
    availWidth: screen.availWidth,
    availHeight: screen.availHeight,
  };
}

/** The size and place the window had when it last closed, kept on this machine. */
export function readBounds(stored: string | null): Bounds | null {
  if (stored === null) return null;
  const bounds = decodeBounds(stored);
  if (bounds._tag === "None") return null;
  const { width, height, left, top } = bounds.value;
  if (![width, height, left, top].every(Number.isFinite)) return null;
  return {
    width: Math.max(MIN_SIZE.width, Math.round(width)),
    height: Math.max(MIN_SIZE.height, Math.round(height)),
    left: Math.round(left),
    top: Math.round(top),
  };
}

function saveBounds(child: Window) {
  if (child.closed || child.outerWidth === 0) return;
  const bounds: Bounds = {
    width: child.outerWidth,
    height: child.outerHeight,
    left: child.screenX,
    top: child.screenY,
  };
  try {
    window.localStorage.setItem(BOUNDS_KEY, JSON.stringify(bounds));
  } catch {
    // Storage full or blocked: the next window opens at the default size.
  }
}

function storedBounds(): Bounds | null {
  try {
    return readBounds(window.localStorage.getItem(BOUNDS_KEY));
  } catch {
    return null;
  }
}

let opened = 0;
let opening = false;

/** Opens the live view in its own window at its remembered size and place, or raises it. */
export async function openLivePopout(target: string): Promise<void> {
  const current = useLivePopoutStore.getState().popout;
  if (current !== null) {
    useLivePopoutStore.setState({ popout: { ...current, target } });
    current.window.focus();
    return;
  }
  if (opening) return;
  opening = true;
  try {
    opened += 1;
    const name = `codeitoris-testpilot:${opened}`;
    await window.desktopBridge?.allowThreadPopout(name);
    const bounds = storedBounds();
    const size = fitToScreen(
      bounds ?? { ...DEFAULT_SIZE, left: window.screenX + 80, top: window.screenY + 80 },
      screenArea(),
    );
    const features = `popup,width=${size.width},height=${size.height},left=${size.left},top=${size.top}`;
    const child = window.open("about:blank", name, features);
    if (child === null) return;
    // The desktop app sizes every pop-out the same, so the remembered size is applied after.
    child.resizeTo(size.width, size.height);
    child.moveTo(size.left, size.top);
    makeNodesWithThisDocument(child.document);
    child.document.title = "TestPilot";
    const stopMirroringStyles = mirrorDocumentStyles(child.document);
    const closed = new Promise<"closed">((resolve) => {
      child.addEventListener("pagehide", () => resolve("closed"), { once: true });
    });
    if ((await Promise.race([stylesLoaded(child.document), closed])) === "closed" || child.closed) {
      stopMirroringStyles();
      return;
    }
    const popout: LivePopout = {
      target,
      window: child,
      container: createPopoutContainer(child.document),
      popups: createPopoutContainer(child.document),
      stopMirroringStyles,
    };
    child.addEventListener("resize", () => saveBounds(child));
    child.addEventListener("pagehide", () => {
      saveBounds(child);
      closeLivePopout();
    });
    useLivePopoutStore.setState({ popout });
  } finally {
    opening = false;
  }
}

export function closeLivePopout(): void {
  const popout = useLivePopoutStore.getState().popout;
  if (popout === null) return;
  useLivePopoutStore.setState({ popout: null });
  saveBounds(popout.window);
  popout.stopMirroringStyles();
  popout.window.close();
}
