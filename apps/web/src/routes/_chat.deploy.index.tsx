import { createFileRoute, redirect } from "@tanstack/react-router";

/** The State page took over from the Deploy page, so old links land there. */
export const Route = createFileRoute("/_chat/deploy/")({
  beforeLoad: () => {
    throw redirect({ to: "/state", replace: true });
  },
});
