import { vi } from "vite-plus/test";

// vi.waitFor gives up after a second and has no config option for it. CI runners need longer.
if (import.meta.env.VITE_SLOW_RUNNER) {
  const waitFor = vi.waitFor;
  vi.waitFor = (callback, options) =>
    waitFor(callback, typeof options === "number" ? options : { timeout: 10_000, ...options });
}
