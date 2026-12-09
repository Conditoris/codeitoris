/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import { wakeSenderOf } from "@conditoris/client/board";

/**
 * Names the teammate whose agent's message started a turn, in place of "Sent by T3 Code", so the
 * chat never shows it as the person's own prompt. Null for every other message.
 */
export function WakeSenderLabel({
  message,
}: {
  readonly message: { readonly id: string; readonly text: string };
}) {
  const sender = wakeSenderOf(message);
  if (sender === null) return null;
  return (
    <p className="me-1 text-2xs text-muted-foreground" data-user-message-attribution="teammate">
      From {sender}'s agent
    </p>
  );
}

export const isWakeMessage = (message: { readonly id: string; readonly text: string }) =>
  wakeSenderOf(message) !== null;
