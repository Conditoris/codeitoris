/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import { MessageSquareTextIcon, SearchIcon, XIcon } from "lucide-react";
import { type FocusEvent, type KeyboardEvent, useRef, useState } from "react";

import { Button } from "~/components/ui/button";
import { InputGroup, InputGroupAddon, InputGroupInput } from "~/components/ui/input-group";
import { Kbd } from "~/components/ui/kbd";
import { Popover, PopoverPopup } from "~/components/ui/popover";

import {
  ASK_EXPLAINED,
  ASK_PLACEHOLDER,
  AskOutcome,
  FollowUp,
  ProjectSelect,
} from "./AskFormParts";
import { ASK_FIELD, askShortcutLabel } from "./askShortcut";
import { useAskStore } from "./askStore";
import { useAskForm } from "./useAskForm";

/** Stands in for the field in a header without the room for one, and opens the dialog. */
export function AskButton() {
  const setDialogOpen = useAskStore((state) => state.setDialogOpen);
  return (
    <Button variant="outline" size="sm" className="shrink-0" onClick={() => setDialogOpen(true)}>
      <MessageSquareTextIcon aria-hidden />
      Ask
    </Button>
  );
}

const holds = (element: HTMLElement | null, target: EventTarget | null) =>
  element !== null && target instanceof Node && element.contains(target);

/**
 * The ask bar in a page header. The person types into it, and the popover under it holds the
 * project, the answer and the way on to a chat.
 */
export function AskField() {
  const [open, setOpen] = useState(false);
  const [visited, setVisited] = useState(false);
  const form = useAskForm(visited);
  const fieldRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);
  const close = () => setOpen(false);

  const firstControl = () => popupRef.current?.querySelector("button") ?? null;

  // The popover is at the end of the document, so the browser's own tab order would skip it.
  const tabIntoPopover = (event: KeyboardEvent) => {
    if (event.key !== "Tab" || event.shiftKey) return;
    const control = firstControl();
    if (control === null) return;
    event.preventDefault();
    control.focus();
  };
  const tabBackToField = (event: KeyboardEvent) => {
    if (event.key !== "Tab" || !event.shiftKey || event.target !== firstControl()) return;
    event.preventDefault();
    inputRef.current?.focus();
  };
  const closeWhenLeft = (event: FocusEvent) => {
    const next = event.relatedTarget;
    if (next !== null && !holds(fieldRef.current, next) && !holds(popupRef.current, next)) close();
  };

  return (
    // The chat header opens the thread's menu on a right-click, and events in the popover reach it.
    <div className="@container w-full max-w-md min-w-44" onContextMenu={(e) => e.stopPropagation()}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          setOpen(true);
          form.ask();
        }}
      >
        <InputGroup
          ref={fieldRef}
          className="[-webkit-app-region:no-drag]"
          onClick={() => setOpen(true)}
          onFocus={() => setVisited(true)}
          onBlur={closeWhenLeft}
        >
          <InputGroupAddon>
            <SearchIcon aria-hidden />
          </InputGroupAddon>
          <InputGroupInput
            {...ASK_FIELD}
            ref={inputRef}
            size="sm"
            aria-label="Question"
            aria-haspopup="dialog"
            autoComplete="off"
            placeholder={ASK_PLACEHOLDER}
            value={form.question}
            onChange={(event) => {
              form.setQuestion(event.currentTarget.value);
              setOpen(true);
            }}
            onKeyDown={tabIntoPopover}
          />
          <InputGroupAddon align="inline-end">
            {form.question === "" ? (
              <Kbd className="hidden @3xs:inline-flex">{askShortcutLabel()}</Kbd>
            ) : (
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label="Clear question"
                onClick={() => {
                  form.setQuestion("");
                  inputRef.current?.focus();
                }}
              >
                <XIcon />
              </Button>
            )}
          </InputGroupAddon>
        </InputGroup>
      </form>
      <Popover
        open={open}
        onOpenChange={(next, { reason, event }) => {
          // The popover has no trigger, so it takes the field for somewhere outside.
          const pressedField = reason === "outside-press" && holds(fieldRef.current, event.target);
          if (!pressedField) setOpen(next);
        }}
      >
        <PopoverPopup
          ref={popupRef}
          anchor={fieldRef}
          align="center"
          initialFocus={false}
          aria-label="Ask about your projects"
          className="w-[min(32rem,calc(100vw-2rem))]"
          onKeyDown={tabBackToField}
        >
          <div className="flex flex-col gap-4">
            <div className="flex items-center gap-2">
              <ProjectSelect form={form} className="flex-1" />
              <Button disabled={!form.canAsk} onClick={form.ask}>
                Ask
              </Button>
            </div>
            {form.result.kind === "idle" ? (
              <p className="text-muted-foreground text-xs">{ASK_EXPLAINED}</p>
            ) : (
              <AskOutcome form={form} onClose={close} />
            )}
            {form.result.kind === "answered" ? (
              <div className="flex items-center justify-between gap-3 border-t pt-3">
                <FollowUp form={form} answer={form.result.answer} onClose={close} />
              </div>
            ) : null}
          </div>
        </PopoverPopup>
      </Popover>
    </div>
  );
}
