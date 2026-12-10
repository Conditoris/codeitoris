import {
  breadcrumbsIntegration,
  browserApiErrorsIntegration,
  close,
  dedupeIntegration,
  eventFiltersIntegration,
  functionToStringIntegration,
  globalHandlersIntegration,
  init,
  linkedErrorsIntegration,
} from "@sentry/browser";

import type { ErrorReportingConfig } from "./reportingConfig";
import { scrubBreadcrumb, scrubEvent } from "./scrub";

/**
 * Only the error capturing parts of the SDK. No session, HTTP context, replay, feedback or tracing
 * integration is installed, so none of them is bundled into this chunk.
 */
export function openClient(config: ErrorReportingConfig): void {
  init({
    ...config,
    defaultIntegrations: false,
    integrations: [
      eventFiltersIntegration(),
      functionToStringIntegration(),
      browserApiErrorsIntegration(),
      // clicked elements can carry what the person wrote, and console lines need consoleIntegration, which is left out
      breadcrumbsIntegration({ dom: false }),
      globalHandlersIntegration(),
      linkedErrorsIntegration(),
      dedupeIntegration(),
    ],
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
      graphQL: { document: false, variables: false },
    },
    beforeSend: scrubEvent,
    beforeBreadcrumb: scrubBreadcrumb,
  });
}

export async function closeClient(): Promise<void> {
  await close();
}
