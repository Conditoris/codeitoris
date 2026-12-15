/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import { SettingsRow, SettingsSection } from "~/components/settings/settingsLayout";
import { Switch } from "~/components/ui/switch";

import { useSessionView } from "./sessionView";

/** Whether sessions, and the app itself, open on the IDE page or in upstream's chat view. */
export function SessionViewSection() {
  const [view, setView] = useSessionView();
  return (
    <SettingsSection title="Sessions">
      <SettingsRow
        title="Open sessions on the IDE page"
        description="Covers the sidebar, notifications, the command palette, links and where the app starts. Off opens the chat view, as T3 Code does. Either page can still switch a session to the other."
        control={
          <Switch
            aria-label="Open sessions on the IDE page"
            checked={view === "ide"}
            onCheckedChange={(checked) => setView(checked ? "ide" : "chat")}
          />
        }
      />
    </SettingsSection>
  );
}
