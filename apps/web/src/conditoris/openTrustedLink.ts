import { ensureLocalApi } from "~/localApi";

const TRUSTED_HOSTS: ReadonlySet<string> = new Set(["linear.app", "github.com"]);

/** Whether `href` is an https page on Linear, GitHub or the dashboard at `dashboardHost`. */
export function isTrustedLink(href: string, dashboardHost: string | null = null): boolean {
  if (!URL.canParse(href)) return false;
  const url = new URL(href);
  if (url.protocol !== "https:" || url.username !== "" || url.password !== "") return false;
  return TRUSTED_HOSTS.has(url.hostname) || (dashboardHost !== null && url.host === dashboardHost);
}

/**
 * Opens a link the backend or Linear handed over in the browser. Anything that is not https on
 * Linear, GitHub or the dashboard is refused, so a bad answer cannot launch another program.
 */
export function openTrustedLink(href: string, dashboardHost: string | null = null): Promise<void> {
  if (!isTrustedLink(href, dashboardHost)) {
    return Promise.reject(
      new Error(
        "Codeitoris opens only https links to Linear, GitHub and the Conditoris dashboard.",
      ),
    );
  }
  return ensureLocalApi().shell.openExternal(href);
}
