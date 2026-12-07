/**
 * The Codeitoris GitHub App, which replaces upstream's "T3 Code for GitHub". Fill these in from
 * the app's settings page after creating it; `conditoris/github-app.md` says where each comes
 * from. An empty client ID keeps the app sign-in off.
 */
export const CODEITORIS_GITHUB_APP = {
  name: "Codeitoris",
  slug: "codeitoris",
  clientId: "",
} as const;

const CLIENT_ID_FLAG = "github_app_client_id";

/** Upstream's app sign-in definition, pointing at the Codeitoris app instead of T3's. */
export function withCodeitorisGitHubApp<AppSignIn extends { appName: string; installUrl: string }>(
  upstream: AppSignIn,
): AppSignIn {
  return {
    ...upstream,
    appName: CODEITORIS_GITHUB_APP.name,
    installUrl: `https://github.com/apps/${CODEITORIS_GITHUB_APP.slug}/installations/new`,
  };
}

/**
 * Adds the Codeitoris app's client ID to a `T3CODE_FEATURE_FLAGS` list, which is where upstream
 * reads it. A list that already names a client ID keeps its own.
 */
export function withCodeitorisGitHubAppFlag(
  list: string | undefined,
  clientId: string = CODEITORIS_GITHUB_APP.clientId,
): string | undefined {
  if (clientId === "") return list;
  const names = (list ?? "").split(",").map((entry) => entry.split("=", 1)[0]!.trim());
  if (names.includes(CLIENT_ID_FLAG)) return list;
  const flag = `${CLIENT_ID_FLAG}=${clientId}`;
  return list?.trim() ? `${list},${flag}` : flag;
}
