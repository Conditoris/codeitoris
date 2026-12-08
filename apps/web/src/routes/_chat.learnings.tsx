import { createFileRoute } from "@tanstack/react-router";

import { LearningsPage } from "../conditoris/learnings/LearningsPage";

export const Route = createFileRoute("/_chat/learnings")({ component: LearningsPage });
