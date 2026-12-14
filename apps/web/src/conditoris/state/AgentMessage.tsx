/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import { ArrowUpIcon } from "lucide-react";
import { useState } from "react";

import { Button } from "~/components/ui/button";
import { InputGroup, InputGroupAddon, InputGroupInput } from "~/components/ui/input-group";

/** The deploy agent's input. `send` opens the chat and answers why it could not, or null. */
export function AgentMessage({
  placeholder,
  send,
}: {
  readonly placeholder: string;
  readonly send: (message: string) => Promise<string | null>;
}) {
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const submit = async () => {
    const text = message.trim();
    if (text === "" || sending) return;
    setSending(true);
    setProblem(null);
    const refusal = await send(text);
    setSending(false);
    setProblem(refusal);
  };

  return (
    <form
      className="flex min-w-0 flex-1 flex-col gap-1.5"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <InputGroup>
        <InputGroupInput
          aria-label="Message the deploy agent"
          placeholder={placeholder}
          value={message}
          onChange={(event) => setMessage(event.currentTarget.value)}
        />
        <InputGroupAddon align="inline-end">
          <Button
            type="submit"
            size="icon-xs"
            variant="secondary"
            aria-label="Send"
            disabled={message.trim() === "" || sending}
          >
            <ArrowUpIcon />
          </Button>
        </InputGroupAddon>
      </InputGroup>
      {problem === null ? null : (
        <p role="alert" className="text-destructive-foreground text-sm">
          {problem}
        </p>
      )}
    </form>
  );
}
