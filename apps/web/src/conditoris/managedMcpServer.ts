/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import { CODEITORIS_MCP_SERVER } from "@conditoris/client/localApi";

/**
 * Why the Settings MCP list locks a server, when Codeitoris owns it. The server writes the
 * `codeitoris` entry with this machine's session and puts it back in every session, so an edit
 * there would do nothing.
 */
export function codeitorisLockedReason(name: string): string | undefined {
  return name === CODEITORIS_MCP_SERVER
    ? "Managed by Codeitoris. Sign in or out on the Codeitoris page."
    : undefined;
}
