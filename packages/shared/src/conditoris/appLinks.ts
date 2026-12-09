// The backend's redirect page for a posted `https://<backend>/s/<id>` link opens
// `codeitoris://app/summaries/<id>`. Ids are random and opaque, so anything else is refused.
const SUMMARY_PATH = /^\/summaries\/([A-Za-z0-9_-]{1,64})\/?$/;

/**
 * The app route for a Codeitoris deep link on the `app` host, such as a smart summary, or null
 * when the link is not one. `url` must already carry a Codeitoris or T3 Code scheme.
 */
export function codeitorisAppPath(url: URL): string | null {
  if (url.host !== "app") return null;
  const summary = SUMMARY_PATH.exec(url.pathname);
  return summary ? `/summaries/${summary[1]}` : null;
}
