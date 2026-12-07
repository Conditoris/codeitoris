import { describe, expect, it } from "vite-plus/test";

import {
  findStaleSeams,
  findUnlistedUpstreamChanges,
  parseNameStatus,
  parseSeamsAllowlist,
} from "./seams.ts";

const SEAMS = [
  "| File | Why | Patch |",
  "| --- | --- | --- |",
  "| `apps/web/src/branding.ts` | Name | Fallback name |",
  "| `pnpm-workspace.yaml` | Workspace | Adds `conditoris` |",
  "Prose mentioning `apps/server/src/ws.ts` is not an entry.",
].join("\r\n");

describe("parseSeamsAllowlist", () => {
  it("reads only the first column of table rows", () => {
    expect([...parseSeamsAllowlist(SEAMS)]).toEqual([
      "apps/web/src/branding.ts",
      "pnpm-workspace.yaml",
    ]);
  });
});

describe("findUnlistedUpstreamChanges", () => {
  const changes = parseNameStatus(
    [
      "M\tapps/web/src/branding.ts",
      "A\tconditoris/SEAMS.md",
      "M\tapps/server/src/ws.ts",
      "D\tapps/web/src/old.ts",
    ].join("\n"),
  );

  it("flags changed and deleted upstream files that are not listed, and allows new files", () => {
    expect(findUnlistedUpstreamChanges(changes, parseSeamsAllowlist(SEAMS))).toEqual([
      { status: "M", path: "apps/server/src/ws.ts" },
      { status: "D", path: "apps/web/src/old.ts" },
    ]);
  });

  it("reports listed files that no longer differ", () => {
    expect(findStaleSeams(changes, parseSeamsAllowlist(SEAMS))).toEqual(["pnpm-workspace.yaml"]);
  });
});
