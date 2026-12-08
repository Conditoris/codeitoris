import { createFileRoute } from "@tanstack/react-router";

import { SkillsPage } from "../conditoris/skills/SkillsPage";

/** `skill` is a skill to open in the side panel, such as one the ask bar cited. */
export const Route = createFileRoute("/_chat/skills")({
  validateSearch: (raw: Record<string, unknown>): { skill?: string } =>
    typeof raw.skill === "string" && raw.skill !== "" ? { skill: raw.skill } : {},
  component: SkillsPage,
});
