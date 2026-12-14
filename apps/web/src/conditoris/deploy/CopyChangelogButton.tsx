/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import { CheckIcon, CopyIcon } from "lucide-react";
import { useState } from "react";

import { Button } from "~/components/ui/button";
import { useCopyToClipboard } from "~/hooks/useCopyToClipboard";

export function CopyChangelogButton({
  text,
  variant = "outline",
}: {
  readonly text: string;
  readonly variant?: "outline" | "default";
}) {
  const [failed, setFailed] = useState(false);
  const { copyToClipboard, isCopied } = useCopyToClipboard({
    onCopy: () => setFailed(false),
    onError: () => setFailed(true),
  });
  return (
    <span className="inline-flex items-center gap-2">
      {failed ? (
        <span role="alert" className="text-destructive-foreground text-xs">
          Couldn't copy. Select the text and copy it yourself.
        </span>
      ) : null}
      <span role="status" className="sr-only">
        {isCopied ? "Changelog copied" : ""}
      </span>
      <Button type="button" variant={variant} onClick={() => copyToClipboard(text, undefined)}>
        {isCopied ? <CheckIcon /> : <CopyIcon />}
        {isCopied ? "Copied" : "Copy for Discord"}
      </Button>
    </span>
  );
}
