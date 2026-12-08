import { createFileRoute } from "@tanstack/react-router";

import { SkillsPage } from "../conditoris/skills/SkillsPage";

export const Route = createFileRoute("/_chat/skills")({ component: SkillsPage });
