import type { SettingsPath } from "../components/settings/settingsSearch";

// Upstream scheduled tasks overlap Conditoris tasks, and no policy key turns them off.
const HIDDEN_SETTINGS_PATHS: ReadonlySet<SettingsPath> = new Set(["/settings/scheduled-tasks"]);

/** Drops hidden pages from the settings sidebar. The routes stay, so in-chat links still work. */
export function withoutHiddenSettingsNavPaths<
  Group extends { readonly paths: ReadonlyArray<SettingsPath> },
>(groups: ReadonlyArray<Group>): ReadonlyArray<Group> {
  return groups.map((group) => ({
    ...group,
    paths: group.paths.filter((path) => !HIDDEN_SETTINGS_PATHS.has(path)),
  }));
}

/** Drops hidden pages from settings search and the command palette. */
export function withoutHiddenSettingsItems<Item extends { readonly to: SettingsPath }>(
  items: ReadonlyArray<Item>,
): ReadonlyArray<Item> {
  return items.filter((item) => !HIDDEN_SETTINGS_PATHS.has(item.to));
}
