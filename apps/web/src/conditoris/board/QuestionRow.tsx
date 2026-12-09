/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { WaitingView } from "@conditoris/client/board";
import { ArrowUpIcon } from "lucide-react";
import { type FormEvent, useState } from "react";

import { Button } from "~/components/ui/button";
import { InputGroup, InputGroupAddon, InputGroupInput } from "~/components/ui/input-group";

import { describeAge } from "../connectionPresentation";
import { boardApi } from "./boardApi";
import { useBoardStore } from "./boardStore";

function errorText(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

/** A question an agent asked the task's owner, answered in place. */
export function QuestionRow({ item, now }: { readonly item: WaitingView; readonly now: number }) {
  const [answer, setAnswer] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const send = async (event: FormEvent) => {
    event.preventDefault();
    const text = answer.trim();
    if (text === "" || sending) return;
    setSending(true);
    setError(null);
    try {
      await boardApi.answerQuestion(item.id, text);
      const board = useBoardStore.getState().board;
      if (board !== null) {
        useBoardStore.setState({
          board: { ...board, waiting: board.waiting.filter((waiting) => waiting.id !== item.id) },
        });
      }
    } catch (cause) {
      setError(errorText(cause));
      setSending(false);
    }
  };

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="flex flex-col">
        <span className="text-sm">{item.text}</span>
        <span className="text-xs text-muted-foreground">
          {item.from}'s agent asked in {item.taskTitle}
          {item.at ? ` · ${describeAge(item.at, now)}` : ""}
        </span>
      </div>
      <form className="max-w-[520px]" onSubmit={(event) => void send(event)}>
        <InputGroup>
          <InputGroupInput
            aria-label={`Answer ${item.from}'s agent`}
            placeholder="Answer your agent"
            maxLength={2000}
            value={answer}
            disabled={sending}
            onChange={(event) => setAnswer(event.target.value)}
          />
          <InputGroupAddon align="inline-end">
            <Button
              type="submit"
              size="icon-xs"
              aria-label="Send answer"
              disabled={sending || answer.trim() === ""}
            >
              <ArrowUpIcon />
            </Button>
          </InputGroupAddon>
        </InputGroup>
      </form>
      {error === null ? null : (
        <p role="alert" className="text-xs text-destructive-foreground">
          {error}
        </p>
      )}
    </div>
  );
}
