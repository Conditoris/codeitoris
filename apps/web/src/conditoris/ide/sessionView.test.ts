import { describe, expect, it } from "vite-plus/test";

import { opensInIde, openedOn, shouldStartOnIde, type ThreadRouteEntry } from "./sessionView";

describe("start page", () => {
  it("reads the opening path from the hash in the desktop app", () => {
    expect(openedOn({ pathname: "/index.html", hash: "" }, true)).toBe("/");
    expect(openedOn({ pathname: "/index.html", hash: "#/board?task=t1" }, true)).toBe("/board");
    expect(openedOn({ pathname: "/tickets", hash: "" }, false)).toBe("/tickets");
  });

  it("moves an app that opened on its start page to the IDE page", () => {
    expect(shouldStartOnIde("/", "ide", "/")).toBe(true);
    expect(shouldStartOnIde("/", "ide", "/draft/d1")).toBe(true);
  });

  it("stays put when the person chose the chat view", () => {
    expect(shouldStartOnIde("/", "chat", "/")).toBe(false);
  });

  it("stays put when the app opened somewhere else or the person moved on", () => {
    expect(shouldStartOnIde("/board", "ide", "/board")).toBe(false);
    expect(shouldStartOnIde("/", "ide", "/tickets")).toBe(false);
  });
});

describe("opening a thread", () => {
  const entry: ThreadRouteEntry = {
    view: "ide",
    preload: false,
    pathname: "/env-1/thread-1",
    keepsChat: false,
    previousPathname: "/board",
    sentDraft: false,
    followsWindow: true,
    narrow: false,
  };

  it("opens it on the IDE page by default, from anywhere or from a deep link", () => {
    expect(opensInIde(entry)).toBe(true);
    expect(opensInIde({ ...entry, previousPathname: null })).toBe(true);
    expect(opensInIde({ ...entry, previousPathname: "/env-1/thread-0" })).toBe(true);
  });

  it("keeps it in the chat view when the person chose or asked for that view", () => {
    expect(opensInIde({ ...entry, view: "chat" })).toBe(false);
    expect(opensInIde({ ...entry, keepsChat: true })).toBe(false);
  });

  it("keeps a sent draft and the chat view's own panel changes in the chat view", () => {
    expect(opensInIde({ ...entry, previousPathname: "/draft/d1", sentDraft: true })).toBe(false);
    expect(opensInIde({ ...entry, previousPathname: "/draft/d1" })).toBe(true);
    expect(opensInIde({ ...entry, previousPathname: "/env-1/thread-1" })).toBe(false);
  });

  it("leaves preloads, phone-sized screens and memory-history routers alone", () => {
    expect(opensInIde({ ...entry, preload: true })).toBe(false);
    expect(opensInIde({ ...entry, narrow: true })).toBe(false);
    expect(opensInIde({ ...entry, followsWindow: false })).toBe(false);
  });
});
