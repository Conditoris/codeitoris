import { describe, expect, it } from "vite-plus/test";

import { openedOn, shouldStartOnIde } from "./startPage";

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
