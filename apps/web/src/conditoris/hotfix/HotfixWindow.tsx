/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { PendingActionView } from "@conditoris/client/deploy";
import type { HotfixRequest, HotfixView } from "@conditoris/client/hotfix";
import { parseScopedThreadKey, scopedThreadKey } from "@t3tools/client-runtime/environment";
import { useNavigate } from "@tanstack/react-router";
import { type ReactNode, useId, useState } from "react";

import { Button } from "~/components/ui/button";
import { Dialog, DialogFooter, DialogPanel, DialogPopup } from "~/components/ui/dialog";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import { Radio, RadioGroup } from "~/components/ui/radio-group";
import { Spinner } from "~/components/ui/spinner";
import { useThreadRefs } from "~/state/entities";

import { useNow } from "../board/useNow";
import { useVisibleInterval } from "../devservers/useVisibleInterval";
import { useOpenSessionDraft } from "../ide/useOpenSessionDraft";
import { StatusPill } from "../StatusPill";
import { useAction } from "../useAction";
import { useBackendData } from "../useBackendData";
import { type HotfixAccess, type HotfixPlace, useHotfixAccess } from "./hotfixAccess";
import { hotfixApi } from "./hotfixApi";
import { HotfixApproval } from "./HotfixApproval";
import { chatOf, linkHotfix, useHotfixChats } from "./hotfixChats";
import {
  approvalEnded,
  approversLine,
  canCancel,
  canRollBack,
  hotfixHeading,
  hotfixName,
  hotfixPrompt,
  hotfixToShow,
  MIN_SKIP_REASON,
  openOn,
  readablePrompt,
  riskPill,
} from "./hotfixModel";
import { FixSource, Heading, Problem, PullRows, Steps, TextButton } from "./HotfixParts";
import { HotfixStartForm } from "./HotfixStartForm";

const POLL_MS = 5_000;
const loadHotfix = (id: string) => hotfixApi.hotfix(id);
const loadHotfixes = () => hotfixApi.hotfixes();
const loadWhileAsking = (prompt: string | null) =>
  prompt === null ? Promise.resolve([]) : hotfixApi.hotfixes();

function Shell({
  open,
  locked,
  onClose,
  children,
}: {
  readonly open: boolean;
  /** While a request runs, closing would leave its outcome unseen. */
  readonly locked: boolean;
  readonly onClose: () => void;
  readonly children: ReactNode;
}) {
  return (
    <Dialog
      open={open}
      disablePointerDismissal
      onOpenChange={(next) => {
        if (!next && !locked) onClose();
      }}
    >
      <DialogPopup className="max-w-xl">{children}</DialogPopup>
    </Dialog>
  );
}

function CloseButton({ onClose }: { readonly onClose: () => void }) {
  return (
    <Button variant="outline" onClick={onClose}>
      Close
    </Button>
  );
}

/** Asks twice, since a cancelled hotfix can't be picked up again. */
function CancelButton({
  pending,
  onCancel,
}: {
  readonly pending: boolean;
  readonly onCancel: () => void;
}) {
  const [asked, setAsked] = useState(false);
  return (
    <Button
      variant="ghost-destructive"
      className="sm:me-auto"
      disabled={pending}
      onClick={() => (asked ? onCancel() : setAsked(true))}
    >
      {pending ? <Spinner /> : null}
      {asked ? "Yes, cancel it" : "Cancel hotfix"}
    </Button>
  );
}

function Risk({ hotfix }: { readonly hotfix: HotfixView }) {
  const risk = hotfix.risk;
  if (risk == null) return null;
  return (
    <div className="flex flex-col items-start gap-2 text-sm">
      <StatusPill {...riskPill(risk)} />
      <ul aria-label="Why" className="list-disc ps-5">
        {risk.reasons.map((reason) => (
          <li key={reason}>{reason}</li>
        ))}
      </ul>
      <p>{approversLine(risk.confirmers)}</p>
    </div>
  );
}

function CheckChoice({
  value,
  title,
  note,
  suggested,
  picked,
}: {
  readonly value: string;
  readonly title: string;
  readonly note: string;
  readonly suggested?: boolean;
  readonly picked: boolean;
}) {
  return (
    <label
      className={`-mx-3 flex cursor-pointer items-start gap-3 rounded-lg px-3 py-2.5 text-sm ${picked ? "bg-accent" : ""}`}
    >
      <Radio value={value} className="mt-0.5" />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="font-medium">{title}</span>
        <span className="text-muted-foreground text-xs">{note}</span>
      </span>
      {suggested ? <StatusPill tone="success" glyph="done" label="Suggested" /> : null}
    </label>
  );
}

/** Built and waiting: the risk, the check on staging or a reason to skip it, and the deploy. */
function ReadyStep({
  hotfix,
  others,
  footer,
  onDeploy,
  pending,
  error,
}: {
  readonly hotfix: HotfixView;
  readonly others: ReactNode;
  readonly footer: ReactNode;
  readonly onDeploy: (skipStaging: string | null) => void;
  readonly pending: boolean;
  readonly error: string | null;
}) {
  const ids = useId();
  const [skip, setSkip] = useState(false);
  const [reason, setReason] = useState("");
  const short = skip && reason.trim().length < MIN_SKIP_REASON;
  return (
    <>
      <DialogPanel>
        <FixSource hotfix={hotfix} />
        <Risk hotfix={hotfix} />
        <div className="flex flex-col gap-1.5">
          <p className="font-medium text-muted-foreground text-xs">Check it first</p>
          <RadioGroup
            aria-label="Check it first"
            value={skip ? "skip" : "check"}
            onValueChange={(value) => setSkip(value === "skip")}
          >
            <CheckChoice
              value="check"
              title="Quick smoke test on staging first"
              note="Only the affected servers. Takes a few minutes."
              suggested
              picked={!skip}
            />
            <CheckChoice
              value="skip"
              title="Skip staging"
              note="Goes straight to players."
              picked={skip}
            />
          </RadioGroup>
        </div>
        {skip ? (
          <div className="flex flex-col gap-2">
            <Label htmlFor={`${ids}-reason`}>Why skip it</Label>
            <Input
              id={`${ids}-reason`}
              placeholder="Kept with the deploy so others can see it"
              value={reason}
              onChange={(event) => setReason(event.target.value)}
            />
            {short ? (
              <p className="text-muted-foreground text-xs">
                Write at least {MIN_SKIP_REASON} characters.
              </p>
            ) : null}
          </div>
        ) : null}
        <Problem>{error}</Problem>
        {others}
      </DialogPanel>
      <DialogFooter>
        {footer}
        <Button disabled={short || pending} onClick={() => onDeploy(skip ? reason.trim() : null)}>
          {pending ? <Spinner /> : null}
          Deploy hotfix
        </Button>
      </DialogFooter>
    </>
  );
}

/** Opens the chat the fix is written in, or a new one on the hotfix branch. */
function ChatButton({
  hotfix,
  onClose,
}: {
  readonly hotfix: HotfixView;
  readonly onClose: () => void;
}) {
  const navigate = useNavigate();
  const chat = useHotfixChats((state) => chatOf(state.links, hotfix.id));
  const threads = useThreadRefs(chat === null && hotfix.thread != null);
  const opener = useOpenSessionDraft();
  const action = useAction<"open">();
  const repos = hotfix.branches.map((branch) => branch.repo);
  // A chat started on another device is found by the thread id the backend kept.
  const ref =
    chat === null
      ? (threads.find((thread) => thread.threadId === hotfix.thread) ?? null)
      : parseScopedThreadKey(chat);
  if (ref !== null) {
    return (
      <Button
        variant="outline"
        onClick={() => {
          if (chat === null) linkHotfix(scopedThreadKey(ref), hotfix.id);
          onClose();
          void navigate({
            to: "/$environmentId/$threadId",
            params: { environmentId: ref.environmentId, threadId: ref.threadId },
          });
        }}
      >
        Open the chat
      </Button>
    );
  }
  if (!opener.canOpen(repos)) return null;
  return (
    <Button
      variant="outline"
      disabled={action.pending !== null}
      title={action.errorFor("open") ?? undefined}
      onClick={() =>
        void action
          .run("open", async () => {
            const problem = await opener.open(repos, hotfixPrompt(hotfix.broken, hotfix));
            if (problem !== null) throw new Error(problem);
          })
          .then((done) => done !== null && onClose())
      }
    >
      Start a chat
    </Button>
  );
}

type DetailAction = "deploy" | "cancel" | "rollback";

/** One hotfix, as its state needs it, kept current while the window is open. */
function HotfixDetail({
  id,
  inChat,
  notice,
  others,
  onClose,
  onBusy,
}: {
  readonly id: string;
  /** Opened from the hotfix's own chat, so there is no chat to go to. */
  readonly inChat: boolean;
  readonly notice: string | null;
  readonly others: ReactNode;
  readonly onClose: () => void;
  readonly onBusy: (busy: boolean) => void;
}) {
  const now = useNow();
  const { state, reload } = useBackendData(id, loadHotfix);
  const action = useAction<DetailAction>();
  const [rollback, setRollback] = useState<PendingActionView | null>(null);
  useVisibleInterval(() => void reload(), POLL_MS);

  const run = <A,>(name: DetailAction, call: () => Promise<A>) => {
    onBusy(true);
    return action.run(name, call).then((result) => {
      onBusy(false);
      void reload();
      return result;
    });
  };

  if (state.kind !== "loaded") {
    return (
      <>
        <Heading title="Hotfix" intro={state.kind === "loading" ? "Loading it." : null} />
        <DialogPanel>
          <Problem>
            {state.kind === "failed" ? `Couldn't load the hotfix: ${state.message}` : null}
          </Problem>
        </DialogPanel>
        <DialogFooter>
          <CloseButton onClose={onClose} />
        </DialogFooter>
      </>
    );
  }

  const hotfix = state.data;
  const heading = hotfixHeading(hotfix);
  const error =
    action.errorFor("deploy") ?? action.errorFor("cancel") ?? action.errorFor("rollback");
  const stale = state.staleBecause === null ? null : `Couldn't refresh it: ${state.staleBecause}`;
  const cancel = canCancel(hotfix) ? (
    <CancelButton
      pending={action.pending === "cancel"}
      onCancel={() => void run("cancel", () => hotfixApi.cancel(hotfix.id))}
    />
  ) : null;
  const close = <CloseButton onClose={onClose} />;
  const rollBack = canRollBack(hotfix) ? (
    <Button
      variant="outline"
      className="sm:me-auto"
      disabled={action.pending !== null}
      onClick={() =>
        void run("rollback", () => hotfixApi.rollBack(hotfix.id)).then(
          (proposed) => proposed !== null && setRollback(proposed),
        )
      }
    >
      {action.pending === "rollback" ? <Spinner /> : null}
      Roll back
    </Button>
  ) : null;
  const deploy = (skipStaging: string | null) =>
    void run("deploy", () =>
      hotfixApi.deploy(hotfix.id, skipStaging === null ? {} : { skipStaging }),
    );

  if (rollback !== null) {
    return (
      <>
        <Heading
          title="Roll back the hotfix"
          intro="Its servers go back to what they ran before it."
        />
        <HotfixApproval
          action={rollback}
          now={now}
          footer={close}
          onSettled={() => void hotfixApi.action(rollback.id).then(setRollback, () => undefined)}
        >
          {rollback.state === "executed" ? <p className="text-sm">The rollback started.</p> : null}
        </HotfixApproval>
      </>
    );
  }

  const body = (() => {
    switch (hotfix.state) {
      case "ready":
        return (
          <ReadyStep
            hotfix={hotfix}
            others={others}
            pending={action.pending === "deploy"}
            error={error ?? stale}
            onDeploy={deploy}
            footer={
              <>
                {rollBack ?? cancel}
                {close}
              </>
            }
          />
        );
      case "approval": {
        const approval = hotfix.action;
        const staging =
          hotfix.skipStaging == null
            ? "The quick smoke test on staging passed."
            : `Staging is skipped: ${hotfix.skipStaging}`;
        if (approval != null && !approvalEnded(approval)) {
          return (
            <HotfixApproval
              action={approval}
              now={now}
              onSettled={() => void reload()}
              footer={
                <>
                  {cancel}
                  {close}
                </>
              }
            >
              <FixSource hotfix={hotfix} />
              {approval.youConfirmed ? null : <Risk hotfix={hotfix} />}
              <p className="text-muted-foreground text-sm">{staging}</p>
              <Problem>{error ?? stale}</Problem>
              {others}
            </HotfixApproval>
          );
        }
        return (
          <>
            <DialogPanel>
              <p className="text-sm">
                {approval == null
                  ? "Getting the approval ready."
                  : `Nobody approved it in time. ${approval.outcome ?? ""}`.trim()}
              </p>
              <Problem>{error ?? stale}</Problem>
              {others}
            </DialogPanel>
            <DialogFooter>
              {cancel}
              {close}
              {approval == null ? null : (
                <Button
                  disabled={action.pending !== null}
                  onClick={() => deploy(hotfix.skipStaging ?? null)}
                >
                  Ask again
                </Button>
              )}
            </DialogFooter>
          </>
        );
      }
      default:
        return (
          <>
            <DialogPanel>
              {hotfix.state === "fixing" || hotfix.state === "building" ? (
                <>
                  <FixSource hotfix={hotfix} />
                  <ul aria-label="Branches" className="flex flex-col text-muted-foreground text-sm">
                    {hotfix.branches.map((branch) => (
                      <li key={branch.repo} className="break-words">
                        {branch.branch} in {branch.repo}
                      </li>
                    ))}
                  </ul>
                </>
              ) : null}
              <Steps hotfix={hotfix} />
              {hotfix.state === "live" ? (
                <PullRows
                  label="Back into main and dev"
                  pulls={hotfix.back}
                  name={(pull) => `Into ${pull.into}`}
                />
              ) : null}
              {notice === null ? null : <p className="text-muted-foreground text-sm">{notice}</p>}
              <Problem>{error ?? stale}</Problem>
              {others}
            </DialogPanel>
            <DialogFooter>
              {rollBack ?? cancel}
              {hotfix.state === "fixing" && !inChat ? (
                <ChatButton hotfix={hotfix} onClose={onClose} />
              ) : null}
              {close}
            </DialogFooter>
          </>
        );
    }
  })();

  return (
    <>
      <Heading title={heading.title} intro={heading.intro} />
      {body}
    </>
  );
}

/** From the Hotfix button: the running hotfix if there is one, else a new one. */
function HotfixHome({
  access,
  onClose,
  onBusy,
}: {
  readonly access: HotfixAccess;
  readonly onClose: () => void;
  readonly onBusy: (busy: boolean) => void;
}) {
  const { state, reload } = useBackendData(null, loadHotfixes);
  const [picked, setPicked] = useState<string | "new" | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const start = useAction<"start">();
  const opener = useOpenSessionDraft();

  if (state.kind !== "loaded" && picked === null) {
    return (
      <>
        <Heading
          title="Hotfix"
          intro={state.kind === "loading" ? "Looking for a running hotfix." : null}
        />
        <DialogPanel>
          <Problem>
            {state.kind === "failed" ? `Couldn't read the hotfixes: ${state.message}` : null}
          </Problem>
        </DialogPanel>
        <DialogFooter>
          <CloseButton onClose={onClose} />
          {state.kind === "failed" ? (
            <Button onClick={() => void reload()}>Try again</Button>
          ) : null}
        </DialogFooter>
      </>
    );
  }

  const hotfixes = state.kind === "loaded" ? state.data : [];
  const shown = picked === "new" ? null : (picked ?? hotfixToShow(hotfixes)?.id ?? null);
  const startable = access.networks.some((network) => openOn(hotfixes, network.slug) === null);
  const others = hotfixes.filter(
    (hotfix) =>
      hotfix.id !== shown && hotfix.state !== "cancelled" && hotfix.state !== "rolled-back",
  );

  if (shown === null) {
    return (
      <HotfixStartForm
        access={access}
        place={null}
        broken=""
        hotfixes={hotfixes}
        pending={start.pending !== null}
        error={start.errorFor("start")}
        cancelLabel="Cancel"
        onCancel={onClose}
        onStart={(request: HotfixRequest) => {
          onBusy(true);
          void start
            .run("start", async () => {
              const hotfix = await hotfixApi.start(request);
              if (request.pull !== undefined) return { hotfix, problem: null };
              const problem = await opener.open(
                hotfix.branches.map((branch) => branch.repo),
                hotfixPrompt(request.broken, hotfix),
              );
              return { hotfix, problem };
            })
            .then((started) => {
              onBusy(false);
              if (started === null) return;
              void reload();
              if (started.problem === null && request.pull === undefined) {
                onClose();
                return;
              }
              setNotice(
                started.problem === null
                  ? null
                  : `${started.problem} The branch is ready. Add the repository as a project to fix it from a chat.`,
              );
              setPicked(started.hotfix.id);
            });
        }}
      />
    );
  }

  return (
    <HotfixDetail
      key={shown}
      id={shown}
      inChat={false}
      notice={notice}
      onClose={onClose}
      onBusy={onBusy}
      others={
        others.length === 0 && !startable ? null : (
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
            {others.map((hotfix) => (
              <TextButton key={hotfix.id} onClick={() => setPicked(hotfix.id)}>
                {hotfix.network}: {hotfixName(hotfix)}
              </TextButton>
            ))}
            {startable ? (
              <TextButton onClick={() => setPicked("new")}>Start another hotfix</TextButton>
            ) : null}
          </div>
        )
      }
    />
  );
}

/**
 * The hotfix window from the Hotfix button, with `hotfixId` null, or from a hotfix chat. Opening it
 * again shows the running hotfix.
 */
export function HotfixWindow({
  hotfixId,
  open,
  onClose,
}: {
  readonly hotfixId: string | null;
  readonly open: boolean;
  readonly onClose: () => void;
}) {
  const access = useHotfixAccess();
  const [busy, setBusy] = useState(false);
  return (
    <Shell open={open} locked={busy} onClose={onClose}>
      {!open ? null : hotfixId !== null ? (
        <HotfixDetail
          id={hotfixId}
          inChat
          notice={null}
          others={null}
          onClose={onClose}
          onBusy={setBusy}
        />
      ) : access === null ? (
        <>
          <Heading title="Hotfix" intro="Codeitoris can't reach your team's backend right now." />
          <DialogFooter>
            <CloseButton onClose={onClose} />
          </DialogFooter>
        </>
      ) : (
        <HotfixHome access={access} onClose={onClose} onBusy={setBusy} />
      )}
    </Shell>
  );
}

export interface HotfixQuestion {
  readonly prompt: string;
  readonly access: HotfixAccess;
  readonly place: HotfixPlace;
}

/**
 * Asks whether a chat message that mentions a hotfix starts one. Every way out but "Start the
 * hotfix" sends the message as a normal one.
 */
export function HotfixAskWindow({
  question,
  thread,
  onRunInChat,
  onStarted,
}: {
  readonly question: HotfixQuestion | null;
  /** The id of the chat thread that asked, kept with the hotfix. */
  readonly thread: string | null;
  readonly onRunInChat: () => void;
  readonly onStarted: (hotfix: HotfixView) => void;
}) {
  const start = useAction<"start">();
  const { state } = useBackendData(question?.prompt ?? null, loadWhileAsking);
  return (
    <Shell open={question !== null} locked={start.pending !== null} onClose={onRunInChat}>
      {question === null ? null : (
        <HotfixStartForm
          access={question.access}
          place={question.place}
          broken={readablePrompt(question.prompt)}
          hotfixes={state.kind === "loaded" ? state.data : []}
          pending={start.pending !== null}
          error={start.errorFor("start")}
          cancelLabel="Run in chat instead"
          onCancel={onRunInChat}
          onStart={(request) =>
            void start
              .run("start", () =>
                hotfixApi.start(thread === null ? request : { ...request, thread }),
              )
              .then((hotfix) => hotfix !== null && onStarted(hotfix))
          }
        />
      )}
    </Shell>
  );
}
