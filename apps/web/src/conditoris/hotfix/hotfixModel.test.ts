import { describe, expect, it } from "vite-plus/test";

import { hotfixPlace, type HotfixAccess } from "./hotfixAccess";
import { briefedHotfix, canRollBack, hotfixPrompt, hotfixToShow, parsePull } from "./hotfixModel";
import { sampleAction, sampleHotfix } from "./hotfixStub";

describe("parsePull", () => {
  const repos = ["acme/claims", "acme/shared"];

  it("reads a GitHub link and owner/name#n", () => {
    expect(parsePull("https://github.com/acme/claims/pull/46", repos)).toBe("acme/claims#46");
    expect(parsePull(" acme/claims#46 ", repos)).toBe("acme/claims#46");
  });

  it("resolves a short name against the network's repositories", () => {
    expect(parsePull("claims #46", repos)).toBe("acme/claims#46");
    expect(parsePull("other #46", repos)).toBeNull();
  });

  it("refuses anything else", () => {
    expect(parsePull("the claims one", repos)).toBeNull();
  });
});

describe("hotfixPrompt", () => {
  const hotfix = sampleHotfix("fixing");

  it("keeps the message and adds the branch, base and where the pull request goes", () => {
    const prompt = hotfixPrompt("hotfix the claims check", hotfix);
    expect(prompt.startsWith("hotfix the claims check\n\n")).toBe(true);
    expect(prompt).toContain("This chat is hotfix `hf-1` for alpha production.");
    expect(prompt).toContain(
      "Branch `hotfix/2026.12.09-1-1` in `acme/claims`, already on GitHub. It starts at `4f1c2a9e0b7d`",
    );
    expect(prompt).toContain("Open the fix as a pull request into that branch");
    expect(prompt).toContain("What is broken: Players can still use claims during events");
  });

  it("leaves out pull request titles, which anyone can write", () => {
    expect(hotfixPrompt("fix it", hotfix)).not.toContain("Block claims on event servers");
  });

  it("is recognised again, so a resend never asks twice", () => {
    expect(briefedHotfix(hotfixPrompt("fix it", hotfix))).toBe("hf-1");
    expect(briefedHotfix("This chat is about hotfix work")).toBeNull();
  });
});

describe("hotfixToShow", () => {
  it("prefers the running hotfix over finished ones", () => {
    const live = sampleHotfix("live", { id: "hf-old" });
    const running = sampleHotfix("ready", { id: "hf-new" });
    expect(hotfixToShow([live, running])?.id).toBe("hf-new");
  });
});

describe("canRollBack", () => {
  it("rolls back a live hotfix, or a failed one that reached production", () => {
    expect(canRollBack(sampleHotfix("live"))).toBe(true);
    expect(canRollBack(sampleHotfix("failed"))).toBe(false);
    expect(
      canRollBack(sampleHotfix("failed", { action: sampleAction({ state: "executed" }) })),
    ).toBe(true);
  });
});

describe("hotfixPlace", () => {
  const access: HotfixAccess = {
    networks: [
      { slug: "alpha", displayName: "Alpha", capability: "deploy" },
      { slug: "beta", displayName: "Beta", capability: "deploy" },
    ] as never,
    repos: [
      { name: "acme/claims", project: "alpha" },
      { name: "acme/shops", project: "beta" },
      { name: "acme/shared", project: "global" },
    ],
    folderRepos: [
      { folder: "/work/claims", name: "acme/claims" },
      { folder: "/work/shared", name: "acme/shared" },
      { folder: "/work/notes", name: "acme/notes" },
    ],
  };

  it("takes the network from the chat's repository", () => {
    expect(hotfixPlace(access, { workspaceRoot: "/work/claims" })).toEqual({
      network: "alpha",
      repos: ["acme/claims"],
    });
  });

  it("asks for the network when the repository runs everywhere", () => {
    expect(hotfixPlace(access, { workspaceRoot: "/work/shared" })).toEqual({
      network: null,
      repos: ["acme/shared"],
    });
  });

  it("offers nothing for a repository that runs on no network", () => {
    expect(hotfixPlace(access, { workspaceRoot: "/work/notes" })).toBeNull();
    expect(hotfixPlace(access, { workspaceRoot: "/elsewhere" })).toBeNull();
  });

  it("looks through a workspace's tracked folders", () => {
    expect(
      hotfixPlace(access, { workspaceRoot: "/work", trackedFolders: [{ path: "/work/claims" }] }),
    ).toEqual({ network: "alpha", repos: ["acme/claims"] });
  });
});
