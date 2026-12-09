import { describe, expect, it } from "vite-plus/test";

import {
  filterAvailableSettingsSearchItems,
  settingsNavGroups,
} from "../components/settings/settingsSearch";

const everything = {
  hasCloudPublicConfig: true,
  hasEnvironment: true,
  hasProviderSettingsEnvironment: true,
  canManageLocalBackend: true,
  isWslSettingsRowVisible: true,
  hasThreadAutoSettlement: true,
  managedTunnelActive: true,
  hasPeerLinkHost: true,
  hasFastWorktreeCheckoutEnvironment: true,
  hasAgentFeedbackEnvironment: true,
  hasTextGeneratorsEnvironment: true,
  hasPrimaryEnvironment: true,
  hasSecretProvidersEnvironment: true,
  hasMcpGatewayEnvironment: true,
};

describe("hidden settings", () => {
  it("leaves scheduled tasks out of the settings sidebar", () => {
    const paths = settingsNavGroups(true, true).flatMap((group) => group.paths);
    expect(paths).not.toContain("/settings/scheduled-tasks");
    expect(paths).toContain("/settings/general");
  });

  it("leaves scheduled tasks out of settings search", () => {
    const targets = filterAvailableSettingsSearchItems(everything).map((item) => item.to);
    expect(targets).not.toContain("/settings/scheduled-tasks");
    expect(targets.length).toBeGreaterThan(0);
  });
});
