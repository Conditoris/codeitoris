import * as Schema from "effect/Schema";
import { describe, expect, it } from "vite-plus/test";

import { BackendUrlError, parseBackendUrl } from "./backendUrl.ts";

const isBackendUrlError = Schema.is(BackendUrlError);

const reasonOf = (raw: string) => {
  const result = parseBackendUrl(raw);
  return isBackendUrlError(result) ? result.reason : result.href;
};

describe("parseBackendUrl", () => {
  it("accepts an https address and drops the trailing slash, query and fragment", () => {
    expect(reasonOf(" https://backend.example.com/api/?x=1#top ")).toBe(
      "https://backend.example.com/api",
    );
  });

  it("accepts plain http only on this machine", () => {
    expect(reasonOf("http://localhost:8080")).toBe("http://localhost:8080/");
    expect(reasonOf("http://[::1]:8080")).toBe("http://[::1]:8080/");
    expect(reasonOf("http://backend.example.com")).toBe("insecure");
  });

  it("names what is wrong with an unusable address", () => {
    expect(reasonOf("   ")).toBe("empty");
    expect(reasonOf("not a url")).toBe("parse");
    expect(reasonOf("ftp://backend.example.com")).toBe("insecure");
    expect(reasonOf("https://user:secret@backend.example.com")).toBe("credentials");
  });
});
