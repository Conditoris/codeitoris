import * as Schema from "effect/Schema";

import { CodeitorisApiError } from "../codeitorisApi";
import { deployApi } from "./deployApi";
import { usePendingActionsStore } from "./pendingActionsStore";

const isApiError = Schema.is(CodeitorisApiError);

/** A 403 means the member lost `deploy`, so the badge and the inbox must catch up. */
function recheckOnForbidden(error: unknown): never {
  if (isApiError(error) && error.status === 403) {
    void usePendingActionsStore.getState().recheckDeployer();
  }
  throw error;
}

/** The calls a person makes on a pending action. */
export const confirmCalls: Pick<typeof deployApi, "confirm" | "schedule" | "watch"> = {
  confirm: (id, request) => deployApi.confirm(id, request).catch(recheckOnForbidden),
  schedule: (id, startAt) => deployApi.schedule(id, startAt).catch(recheckOnForbidden),
  watch: (id) => deployApi.watch(id).catch(recheckOnForbidden),
};
