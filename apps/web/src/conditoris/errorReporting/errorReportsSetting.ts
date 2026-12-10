import * as Schema from "effect/Schema";

import { readLocalStorageValue, useLocalStorage } from "~/hooks/useLocalStorage";

export const ERROR_REPORTS_KEY = "codeitoris.sendErrorReports";

// release builds send reports unless the person turns them off; dev builds never do unless turned on
const defaultOn = import.meta.env.PROD;

export function useErrorReportsSetting() {
  return useLocalStorage<boolean, boolean>(ERROR_REPORTS_KEY, defaultOn, Schema.Boolean);
}

export function errorReportsWanted(): boolean {
  return readLocalStorageValue(ERROR_REPORTS_KEY, defaultOn, Schema.Boolean);
}
