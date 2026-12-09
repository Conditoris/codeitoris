/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import { CheckIcon, LinkIcon } from "lucide-react";
import { useState } from "react";

import { Button } from "~/components/ui/button";
import { useCopyToClipboard } from "~/hooks/useCopyToClipboard";

/** Copies the summary's https link, and says so on the button until the next copy can run. */
export function CopyLinkButton({
  link,
  topic,
  size = "sm",
}: {
  readonly link: string;
  readonly topic: string;
  readonly size?: "sm" | "xs";
}) {
  const [failed, setFailed] = useState(false);
  const { copyToClipboard, isCopied } = useCopyToClipboard({
    onCopy: () => setFailed(false),
    onError: () => setFailed(true),
  });
  return (
    <span className="inline-flex items-center gap-2">
      <Button
        size={size}
        variant="outline"
        aria-label={isCopied ? `Copied the link to ${topic}` : `Copy the link to ${topic}`}
        onClick={(event) => {
          event.stopPropagation();
          copyToClipboard(link, undefined);
        }}
      >
        {isCopied ? <CheckIcon /> : <LinkIcon />}
        {isCopied ? "Copied" : "Copy link"}
      </Button>
      <span role="status" className="sr-only">
        {isCopied ? "Link copied" : ""}
      </span>
      {failed ? (
        <span role="alert" className="text-destructive-foreground text-xs">
          Couldn't copy. Select the link and copy it yourself: {link}
        </span>
      ) : null}
    </span>
  );
}
