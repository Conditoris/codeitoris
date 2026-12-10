import { APP_VERSION } from "../../branding";
import { subscribeLocalStorageKey } from "~/hooks/useLocalStorage";

import { ERROR_REPORTS_KEY, errorReportsWanted } from "./errorReportsSetting";
import { errorReportingConfig } from "./reportingConfig";
import { reportingSwitch } from "./reportingSwitch";

/**
 * Starts Sentry when the build carries a DSN and the "Send error reports" setting is on, and closes it
 * when the setting is turned off. The SDK loads only when it is first opened.
 */
export function startErrorReporting(): void {
  const config = errorReportingConfig(import.meta.env, APP_VERSION);
  if (!config) return;

  const apply = reportingSwitch(
    {
      open: async () => (await import("./sentryClient")).openClient(config),
      close: async () => (await import("./sentryClient")).closeClient(),
    },
    errorReportsWanted,
  );
  void apply();
  subscribeLocalStorageKey(ERROR_REPORTS_KEY, () => void apply());
}
