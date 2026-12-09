/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import { SettingsRow, SettingsSection } from "~/components/settings/settingsLayout";
import { Switch } from "~/components/ui/switch";

import { useStartPage } from "./startPage";

/** Whether the app opens on the IDE page or on upstream's chat view. */
export function StartPageSection() {
  const [startPage, setStartPage] = useStartPage();
  return (
    <SettingsSection title="Start page">
      <SettingsRow
        title="Open on the IDE page"
        description="Off opens the chat view instead, as T3 Code does. The IDE page stays in the sidebar either way."
        control={
          <Switch
            aria-label="Open on the IDE page"
            checked={startPage === "ide"}
            onCheckedChange={(checked) => setStartPage(checked ? "ide" : "chat")}
          />
        }
      />
    </SettingsSection>
  );
}
