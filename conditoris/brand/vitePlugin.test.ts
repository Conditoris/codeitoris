import { describe, expect, it } from "vite-plus/test";

import { rewriteBrand } from "./vitePlugin.ts";

describe("rewriteBrand", () => {
  it("renames every occurrence without changing the line count", () => {
    const code = 'const title = "T3 Code";\nconst help = "Quit T3 Code? T3 Code will stop.";\n';
    const result = rewriteBrand(code);
    expect(result?.code).toBe(
      'const title = "Codeitoris";\nconst help = "Quit Codeitoris? Codeitoris will stop.";\n',
    );
    expect(result?.code.split("\n")).toHaveLength(code.split("\n").length);
  });

  it("leaves code without the upstream name untouched", () => {
    expect(rewriteBrand('const scheme = "t3code";')).toBeNull();
  });
});
