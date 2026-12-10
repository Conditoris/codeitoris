import { APP_VERSION } from "../../branding";
import { errorReportingConfig } from "./reportingConfig";
import { scrubBreadcrumb, scrubEvent } from "./scrub";

// Sessions carry a per-install id, and HttpContext sends the user agent and page URL with its query.
const DROPPED_INTEGRATIONS = new Set(["BrowserSession", "HttpContext"]);

/** Starts Sentry when the build carries a DSN. The SDK loads only then, after the first render. */
export function startErrorReporting(): void {
  const config = errorReportingConfig(import.meta.env, APP_VERSION);
  if (!config) return;

  void import("@sentry/browser")
    .then((Sentry) => {
      Sentry.init({
        ...config,
        dataCollection: {
          userInfo: false,
          cookies: false,
          httpHeaders: false,
          httpBodies: [],
          urlQueryParams: false,
          graphQL: { document: false, variables: false },
        },
        integrations: (defaults) =>
          defaults.filter((integration) => !DROPPED_INTEGRATIONS.has(integration.name)),
        beforeSend: scrubEvent,
        beforeBreadcrumb: scrubBreadcrumb,
      });
    })
    .catch(() => undefined);
}
