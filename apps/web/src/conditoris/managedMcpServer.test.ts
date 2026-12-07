import { describe, expect, it } from "vite-plus/test";

import { codeitorisLockedReason } from "./managedMcpServer";

describe("codeitorisLockedReason", () => {
  it("locks only the entry Codeitoris writes", () => {
    expect(codeitorisLockedReason("codeitoris")).toContain("Managed by Codeitoris");
    expect(codeitorisLockedReason("github")).toBeUndefined();
  });
});
