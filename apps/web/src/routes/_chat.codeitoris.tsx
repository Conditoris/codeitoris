import { createFileRoute } from "@tanstack/react-router";

import { CodeitorisPage } from "../conditoris/CodeitorisPage";

export const Route = createFileRoute("/_chat/codeitoris")({ component: CodeitorisPage });
