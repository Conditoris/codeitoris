/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import { UsersIcon } from "lucide-react";

import { PageNavItem } from "../PageNavItem";
import { tabPaths } from "../pagePaths";
import { useBoardStore } from "./boardStore";

/** The Team page's sidebar entry, with how many questions and handoffs wait on the person. */
export function TeamNavItem() {
  const waiting = useBoardStore((state) => state.board?.waiting.length ?? 0);
  return (
    <PageNavItem
      to="/board"
      paths={tabPaths("team")}
      label="Team"
      Icon={UsersIcon}
      count={waiting}
      countLabel={`${waiting} waiting on you`}
      countVariant="warning"
    />
  );
}
