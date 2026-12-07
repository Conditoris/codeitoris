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

  it("renames the hyphenated name in German compounds", () => {
    expect(rewriteBrand('"Aktualisiere den T3-Code-Server."')?.code).toBe(
      '"Aktualisiere den Codeitoris-Server."',
    );
  });

  it("leaves code without the upstream name untouched", () => {
    expect(rewriteBrand('const scheme = "t3code";')).toBeNull();
  });
});
