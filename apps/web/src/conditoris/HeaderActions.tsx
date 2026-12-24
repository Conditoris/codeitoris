import { useEffect, useRef, useState } from "react";

import { observeResize } from "~/lib/observeResize";
import { cn } from "~/lib/utils";

import { AskButton, AskField } from "./ask/AskField";
import { useCodeitorisStatusStore } from "./codeitorisStatusStore";
import { OpenInIdeButton } from "./ide/OpenInIdeButton";
import { InboxButton } from "./inbox/InboxButton";

// Below this the title, the inbox and a field wide enough to type in don't fit side by side.
const ASK_FIELD_MIN_HEADER_PX = 480;

function SignedInActions() {
  const ref = useRef<HTMLDivElement>(null);
  const [fitsField, setFitsField] = useState(false);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- measures the header, whose width follows the sidebar and panels rather than the window.
  useEffect(() => {
    const header = ref.current?.parentElement;
    if (!header) return;
    return observeResize(header, ([entry]) => {
      if (entry) setFitsField(entry.contentRect.width >= ASK_FIELD_MIN_HEADER_PX);
    });
  }, []);

  return (
    <div
      ref={ref}
      className={cn(
        "ms-auto flex items-center justify-end gap-1",
        fitsField ? "flex-1" : "shrink-0",
      )}
    >
      <InboxButton />
      {fitsField ? <AskField /> : <AskButton />}
    </div>
  );
}

/** What Codeitoris adds to every page header: the IDE switch in a chat, the inbox and the ask bar. */
export function HeaderActions() {
  const signedIn = useCodeitorisStatusStore((state) => state.status?.account.state === "signed-in");
  return (
    <>
      <OpenInIdeButton />
      {signedIn ? <SignedInActions /> : null}
    </>
  );
}
