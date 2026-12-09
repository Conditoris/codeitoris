import { createFileRoute } from "@tanstack/react-router";

import { IdePage } from "../conditoris/ide/IdePage";

const text = (value: unknown) => (typeof value === "string" && value !== "" ? value : undefined);

/** `env` and `thread` name the open session. `reviewDraft` names a session on another machine whose review draft is open. */
export const Route = createFileRoute("/_chat/ide")({
  validateSearch: (
    raw: Record<string, unknown>,
  ): { env?: string; thread?: string; reviewDraft?: string } => {
    const env = text(raw.env);
    const thread = text(raw.thread);
    const reviewDraft = text(raw.reviewDraft);
    return {
      ...(env === undefined ? {} : { env }),
      ...(thread === undefined ? {} : { thread }),
      ...(reviewDraft === undefined ? {} : { reviewDraft }),
    };
  },
  component: IdePage,
});
