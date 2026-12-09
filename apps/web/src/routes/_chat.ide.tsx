import { createFileRoute } from "@tanstack/react-router";

import { IdePage } from "../conditoris/ide/IdePage";

const text = (value: unknown) => (typeof value === "string" && value !== "" ? value : undefined);

/** `env` and `thread` name the open session. */
export const Route = createFileRoute("/_chat/ide")({
  validateSearch: (raw: Record<string, unknown>): { env?: string; thread?: string } => {
    const env = text(raw.env);
    const thread = text(raw.thread);
    return {
      ...(env === undefined ? {} : { env }),
      ...(thread === undefined ? {} : { thread }),
    };
  },
  component: IdePage,
});
