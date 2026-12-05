/** Must match the schemes in apps/desktop/src/electron/ElectronProtocol.ts. */
export const CODEITORIS_APP_SCHEME = "codeitoris";

// Upstream's schemes still parse: the OS only routes Codeitoris schemes here, and a link a T3 Code
// user pastes in should still open.
export const APP_LINK_PROTOCOL = /^(?:codeitoris|t3code)(?:-[a-z]+)?:$/;

export const DESKTOP_RENDERER_PROTOCOLS: ReadonlyArray<string> = [
  "codeitoris:",
  "codeitoris-dev:",
  "t3code:",
  "t3code-dev:",
];
