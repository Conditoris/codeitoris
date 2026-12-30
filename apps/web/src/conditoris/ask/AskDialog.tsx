/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import { Link } from "@tanstack/react-router";
import { type RefObject, useRef } from "react";

import { Alert, AlertAction, AlertDescription, AlertTitle } from "~/components/ui/alert";
import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "~/components/ui/dialog";
import { Input } from "~/components/ui/input";

import { useCodeitorisStatusStore } from "../codeitorisStatusStore";
import {
  ASK_EXPLAINED,
  ASK_PLACEHOLDER,
  AskOutcome,
  FollowUp,
  ProjectSelect,
} from "./AskFormParts";
import { useAskShortcut } from "./askShortcut";
import { useAskStore } from "./askStore";
import { useAskForm } from "./useAskForm";
import { useCodeSearch } from "./useCodeSearch";

function AskForm({
  inputRef,
  onClose,
}: {
  readonly inputRef: RefObject<HTMLInputElement | null>;
  readonly onClose: () => void;
}) {
  const form = useAskForm(true);
  return (
    <>
      <DialogPanel>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            form.ask();
          }}
          className="flex flex-col gap-2 sm:flex-row"
        >
          <Input
            ref={inputRef}
            aria-label="Question"
            placeholder={ASK_PLACEHOLDER}
            value={form.question}
            onChange={(event) => form.setQuestion(event.currentTarget.value)}
          />
          <ProjectSelect form={form} className="sm:w-44" />
          <Button type="submit" disabled={!form.canAsk}>
            Ask
          </Button>
        </form>
        <AskOutcome form={form} onClose={onClose} />
      </DialogPanel>
      {form.result.kind === "answered" ? (
        <DialogFooter className="sm:items-center sm:justify-between">
          <FollowUp form={form} answer={form.result.answer} onClose={onClose} />
        </DialogFooter>
      ) : null}
    </>
  );
}

function SignInNeeded({ onClose }: { readonly onClose: () => void }) {
  return (
    <DialogPanel>
      <Alert variant="info">
        <AlertTitle>Sign in to ask</AlertTitle>
        <AlertDescription>
          Answers come from your team's Conditoris backend, and this machine is not signed in to
          one.
        </AlertDescription>
        <AlertAction>
          <Button
            size="compact"
            variant="outline"
            render={<Link to="/codeitoris" />}
            onClick={onClose}
          >
            Open Codeitoris settings
          </Button>
        </AlertAction>
      </Alert>
    </DialogPanel>
  );
}

function AskBody({
  inputRef,
  onClose,
}: {
  readonly inputRef: RefObject<HTMLInputElement | null>;
  readonly onClose: () => void;
}) {
  const account = useCodeitorisStatusStore((state) => state.status?.account.state ?? null);
  if (account !== null && account !== "signed-in") return <SignInNeeded onClose={onClose} />;
  return <AskForm inputRef={inputRef} onClose={onClose} />;
}

/**
 * The ask dialog: a quick question about any project the member can view, answered from the team's
 * notes, or by an agent that looks in the code. It stands in for the header's ask field where there
 * is no room for one. Mounted once, with the shortcut and the code search for both.
 */
export function AskDialog() {
  useAskShortcut();
  useCodeSearch();
  const open = useAskStore((state) => state.dialogOpen);
  const setOpen = useAskStore((state) => state.setDialogOpen);
  const inputRef = useRef<HTMLInputElement>(null);
  const close = () => setOpen(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogPopup className="max-w-2xl" initialFocus={inputRef}>
        <DialogHeader>
          <DialogTitle>Ask about your projects</DialogTitle>
          <DialogDescription>{ASK_EXPLAINED}</DialogDescription>
        </DialogHeader>
        <AskBody inputRef={inputRef} onClose={close} />
      </DialogPopup>
    </Dialog>
  );
}
