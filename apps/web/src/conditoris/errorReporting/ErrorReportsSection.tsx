/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import { SettingsRow, SettingsSection } from "~/components/settings/settingsLayout";
import { Switch } from "~/components/ui/switch";

import { useErrorReportsSetting } from "./errorReportsSetting";

/** Whether the app sends its own crashes and errors to the Conditoris Sentry. */
export function ErrorReportsSection() {
  const [send, setSend] = useErrorReportsSetting();
  return (
    <SettingsSection title="Error reports">
      <SettingsRow
        title="Send error reports"
        description="Sends the app's own errors to Conditoris so they can be fixed. Reports leave out your account, IP address, home folder and anything you type."
        control={
          <Switch aria-label="Send error reports" checked={send} onCheckedChange={setSend} />
        }
      />
    </SettingsSection>
  );
}
