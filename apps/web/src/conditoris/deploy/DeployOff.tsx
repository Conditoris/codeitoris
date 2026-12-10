/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "~/components/ui/empty";
import { WorkspacePageContainer } from "~/components/WorkspacePageContainer";

import { ConditorisPageShell } from "../ConditorisPageShell";

/** What a production build shows on a deploy route while the backend's deploy routes don't exist. */
export function DeployOff() {
  return (
    <ConditorisPageShell area="deploy" title="Deploy">
      <WorkspacePageContainer width="wide">
        <Empty size="compact" className="min-h-40">
          <EmptyHeader>
            <EmptyTitle>Deploy isn't available yet</EmptyTitle>
            <EmptyDescription>
              This version of Codeitoris can't deploy yet. A later update turns it on.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      </WorkspacePageContainer>
    </ConditorisPageShell>
  );
}
