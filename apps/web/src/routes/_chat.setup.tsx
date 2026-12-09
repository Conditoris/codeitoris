import { createFileRoute } from "@tanstack/react-router";

import { SetupPage } from "../conditoris/setup/SetupPage";

export const Route = createFileRoute("/_chat/setup")({
  component: SetupPage,
});
