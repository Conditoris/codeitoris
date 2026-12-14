/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { HotfixRequest, HotfixView } from "@conditoris/client/hotfix";
import { type ReactNode, useId, useState } from "react";

import { Button } from "~/components/ui/button";
import { DialogFooter, DialogPanel } from "~/components/ui/dialog";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { Spinner } from "~/components/ui/spinner";
import { Textarea } from "~/components/ui/textarea";

import { type HotfixAccess, type HotfixPlace, reposOn } from "./hotfixAccess";
import { hotfixName, openOn, parsePull, shortRepo } from "./hotfixModel";
import { Heading, Problem } from "./HotfixParts";

export interface Choice {
  readonly value: string;
  readonly label: string;
}

function Field({
  id,
  label,
  children,
}: {
  readonly id: string;
  readonly label: string;
  readonly children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={id}>{label}</Label>
      {children}
    </div>
  );
}

function Pick({
  id,
  choices,
  value,
  placeholder,
  onPick,
}: {
  readonly id: string;
  readonly choices: ReadonlyArray<Choice>;
  readonly value: string | null;
  readonly placeholder: string;
  readonly onPick: (value: string | null) => void;
}) {
  return (
    <Select items={choices} value={value} onValueChange={onPick}>
      <SelectTrigger id={id}>
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectPopup>
        {choices.map((choice) => (
          <SelectItem key={choice.value} value={choice.value}>
            {choice.label}
          </SelectItem>
        ))}
      </SelectPopup>
    </Select>
  );
}

const only = <T,>(items: ReadonlyArray<T>): T | null => (items.length === 1 ? items[0]! : null);

/** What is broken, where, and the pull request if there is one. */
export function HotfixStartForm({
  access,
  place,
  broken: initial,
  hotfixes,
  pending,
  error,
  cancelLabel,
  onCancel,
  onStart,
}: {
  readonly access: HotfixAccess;
  /** What the chat already says about where the problem is. Null outside a chat. */
  readonly place: HotfixPlace | null;
  readonly broken: string;
  /** The hotfixes that exist, as far as the window knows. */
  readonly hotfixes: ReadonlyArray<HotfixView>;
  readonly pending: boolean;
  readonly error: string | null;
  readonly cancelLabel: string;
  readonly onCancel: () => void;
  readonly onStart: (request: HotfixRequest) => void;
}) {
  const ids = useId();
  const known = place?.network ?? only(access.networks)?.slug ?? null;
  const [broken, setBroken] = useState(initial);
  const [pickedNetwork, setPickedNetwork] = useState<string | null>(null);
  const [pickedRepo, setPickedRepo] = useState<string | null>(null);
  const [pullText, setPullText] = useState("");
  const [tried, setTried] = useState(false);

  const network = known ?? pickedNetwork;
  const onNetwork = network === null ? [] : reposOn(access, network);
  const repos = place === null ? onNetwork : place.repos;
  const repo =
    only(repos) ?? (pickedRepo !== null && repos.includes(pickedRepo) ? pickedRepo : null);
  const withPull = pullText.trim() !== "";
  const pull = withPull ? parsePull(pullText, onNetwork) : null;
  const running = openOn(hotfixes, network);
  const networkName =
    access.networks.find((candidate) => candidate.slug === network)?.displayName ?? network;

  const missing = (): string | null => {
    if (broken.trim() === "") return "Say what is broken.";
    if (network === null) return "Pick the network it is broken on.";
    if (withPull && pull === null) {
      return "Paste the pull request's GitHub link, or write it as owner/name#46.";
    }
    if (!withPull && repo === null) return "Pick the repository the fix goes in.";
    return null;
  };
  const problem = missing();

  const start = () => {
    setTried(true);
    if (problem !== null || network === null || pending) return;
    onStart({
      network,
      broken: broken.trim(),
      ...(pull !== null ? { pull } : repo !== null ? { repos: [repo] } : {}),
    });
  };

  return (
    <>
      <Heading
        title="Start a hotfix"
        intro="It starts from what production runs now, so nothing unfinished goes out with it."
      />
      <DialogPanel>
        <Field id={`${ids}-broken`} label="What is broken">
          <Textarea
            id={`${ids}-broken`}
            rows={2}
            value={broken}
            onChange={(event) => setBroken(event.target.value)}
          />
        </Field>
        {known !== null ? null : (
          <Field id={`${ids}-network`} label="Network">
            <Pick
              id={`${ids}-network`}
              choices={access.networks.map(({ slug, displayName }) => ({
                value: slug,
                label: displayName,
              }))}
              value={pickedNetwork}
              placeholder="Where players see it"
              onPick={setPickedNetwork}
            />
          </Field>
        )}
        <Field id={`${ids}-pull`} label="Pull request, if there is one">
          <Input
            id={`${ids}-pull`}
            autoComplete="off"
            spellCheck={false}
            placeholder={
              place === null
                ? "Leave empty and the agent starts a chat to fix it"
                : "Leave empty and the agent fixes it in this chat"
            }
            value={pullText}
            onChange={(event) => setPullText(event.target.value)}
          />
        </Field>
        {withPull || network === null || only(repos) !== null ? null : (
          <Field id={`${ids}-repo`} label="Repository">
            <Pick
              id={`${ids}-repo`}
              choices={repos.map((name) => ({ value: name, label: shortRepo(name) }))}
              value={repo}
              placeholder="Where the fix goes"
              onPick={setPickedRepo}
            />
          </Field>
        )}
        {running === null ? null : (
          <p className="text-muted-foreground text-sm">
            {networkName} already has a hotfix open, "{hotfixName(running)}". Finish or cancel it
            before you start another.
          </p>
        )}
        <Problem>{error ?? (tried && running === null ? problem : null)}</Problem>
      </DialogPanel>
      <DialogFooter>
        <Button variant="outline" disabled={pending} onClick={onCancel}>
          {cancelLabel}
        </Button>
        <Button disabled={pending || running !== null} onClick={start}>
          {pending ? <Spinner /> : null}
          Start the hotfix
        </Button>
      </DialogFooter>
    </>
  );
}
