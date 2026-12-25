/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import { TicketIcon } from "lucide-react";

import { PageNavItem } from "../PageNavItem";
import { usePolledCount } from "../usePolledCount";
import { ticketsApi } from "./ticketsApi";
import { todoCount } from "./ticketsModel";

const loadTodoCount = () => ticketsApi.mine().then((list) => todoCount(list.tickets));

/** The Tickets page's sidebar entry, with how many tickets assigned to the member are in Todo. */
export function TicketsNavItem() {
  const todo = usePolledCount(loadTodoCount);
  return (
    <PageNavItem
      to="/tickets"
      label="Tickets"
      Icon={TicketIcon}
      count={todo}
      countLabel={`${todo} assigned to you in Todo`}
    />
  );
}
