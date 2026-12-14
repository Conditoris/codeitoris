/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { HotfixPull, HotfixView } from "@conditoris/client/hotfix";
import type { MoveStep } from "@conditoris/client/pipeline";
import type { ComponentProps, ReactNode } from "react";

import { DialogDescription, DialogHeader, DialogTitle } from "~/components/ui/dialog";
import { toastManager } from "~/components/ui/toast";

import { openTrustedLink } from "../openTrustedLink";
import { StatusPill } from "../StatusPill";
import { messageOf } from "../useBackendData";
import { pullPill, shortRepo, stepPill } from "./hotfixModel";

export function Heading({
  title,
  intro,
}: {
  readonly title: string;
  readonly intro: string | null;
}) {
  return (
    <DialogHeader>
      <DialogTitle>{title}</DialogTitle>
      {intro === null ? null : <DialogDescription>{intro}</DialogDescription>}
    </DialogHeader>
  );
}

export function Problem({ children }: { readonly children: string | null }) {
  return children === null ? null : (
    <p role="alert" className="text-destructive-foreground text-sm">
      {children}
    </p>
  );
}

export function Rows({
  children,
  label,
}: {
  readonly children: ReactNode;
  readonly label: string;
}) {
  return (
    <ul aria-label={label} className="flex flex-col divide-y border-y">
      {children}
    </ul>
  );
}

export function Row({
  name,
  children,
}: {
  readonly name: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <li className="flex items-center gap-3 py-2 text-sm">
      <span className="min-w-0 flex-1 break-words">{name}</span>
      {children}
    </li>
  );
}

export function TextButton(props: ComponentProps<"button">) {
  return (
    <button
      type="button"
      className="cursor-pointer rounded-sm text-left text-foreground underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      {...props}
    />
  );
}

export function PullLink({ pull }: { readonly pull: HotfixPull }) {
  return (
    <TextButton
      title={pull.title}
      onClick={() =>
        void openTrustedLink(pull.url).catch((cause: unknown) =>
          toastManager.add({ type: "error", title: messageOf(cause) }),
        )
      }
    >
      {shortRepo(pull.repo)} #{pull.number}
    </TextButton>
  );
}

/** Where the fix goes and whose pull requests it is made of. */
export function FixSource({ hotfix }: { readonly hotfix: HotfixView }) {
  return (
    <div className="flex flex-col text-muted-foreground text-sm">
      <p>{hotfix.servers}</p>
      {hotfix.pulls.map((pull) => (
        <p key={`${pull.repo}#${pull.number}`}>
          <PullLink pull={pull} /> by {pull.author}
        </p>
      ))}
    </div>
  );
}

export function PullRows({
  label,
  pulls,
  name,
}: {
  readonly label: string;
  readonly pulls: ReadonlyArray<HotfixPull>;
  readonly name: (pull: HotfixPull) => ReactNode;
}) {
  return pulls.length === 0 ? null : (
    <Rows label={label}>
      {pulls.map((pull) => (
        <Row key={`${pull.repo}#${pull.number}`} name={name(pull)}>
          <StatusPill {...pullPill(pull)} />
        </Row>
      ))}
    </Rows>
  );
}

const playersLine = (step: MoveStep) =>
  step.note ?? (step.players == null ? null : `${step.players} players`);

export function Steps({ hotfix }: { readonly hotfix: HotfixView }) {
  return hotfix.steps.length === 0 ? null : (
    <ol aria-label="Progress" className="flex flex-col divide-y border-y">
      {hotfix.steps.map((step, index) => (
        <li key={step.name} className="flex items-center gap-3 py-1.5 text-sm">
          <span className="w-4 shrink-0 text-muted-foreground tabular-nums">{index + 1}</span>
          <span className="min-w-0 flex-1 break-words">{step.name}</span>
          <span className="text-muted-foreground text-xs">{playersLine(step)}</span>
          <StatusPill {...stepPill(step, hotfix.state)} />
        </li>
      ))}
    </ol>
  );
}
