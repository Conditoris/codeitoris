/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { NetworkView, ProposalView, SkillView } from "@conditoris/client/memory";
import { type FormEvent, useState } from "react";

import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { Spinner } from "~/components/ui/spinner";
import { Textarea } from "~/components/ui/textarea";

import { holds, holdsAnywhere, type MemberAccess, skillScopeLabel } from "../memberAccess";
import { useAction } from "../useAction";
import { skillsApi } from "./skillsApi";

/** What the form files: a new skill, a change or retirement of one, or a new revision. */
export type ProposalFormMode =
  | { readonly kind: "new" }
  | { readonly kind: "edit"; readonly skill: SkillView; readonly body: string }
  | { readonly kind: "retire"; readonly skill: SkillView }
  | { readonly kind: "revise"; readonly proposal: ProposalView };

const MAX_BODY = 8000;

const HEADING: Record<ProposalFormMode["kind"], string> = {
  new: "Propose a skill",
  edit: "Propose a change",
  retire: "Propose retiring it",
  revise: "Revise this proposal",
};

const SUBMIT: Record<ProposalFormMode["kind"], string> = {
  new: "Propose",
  edit: "Propose the change",
  retire: "Propose retiring it",
  revise: "Save the new revision",
};

/** The scopes the member may propose a new skill in: those where they hold `develop`. */
function proposableScopes(access: MemberAccess, networks: ReadonlyArray<NetworkView>) {
  return [
    ...(holdsAnywhere(access, "develop") ? ["global"] : []),
    ...networks
      .filter((network) => holds(access, "develop", network.slug))
      .map((network) => `network:${network.slug}`),
  ];
}

function initialText(mode: ProposalFormMode) {
  switch (mode.kind) {
    case "new":
      return { description: "", body: "", rationale: "" };
    case "edit":
      return { description: mode.skill.description, body: mode.body, rationale: "" };
    case "retire":
      return { description: "", body: "", rationale: "" };
    case "revise":
      return {
        description: mode.proposal.summary.description,
        body: mode.proposal.body,
        rationale: mode.proposal.rationale,
      };
  }
}

export function ProposalForm({
  mode,
  access,
  networks,
  onFiled,
  onCancel,
}: {
  readonly mode: ProposalFormMode;
  readonly access: MemberAccess;
  readonly networks: ReadonlyArray<NetworkView>;
  readonly onFiled: (proposal: ProposalView) => void;
  readonly onCancel: () => void;
}) {
  const scopes = proposableScopes(access, networks);
  const [name, setName] = useState("");
  const [scope, setScope] = useState(scopes[0] ?? "global");
  const [text, setText] = useState(() => initialText(mode));
  const action = useAction<"file">();
  const writesBody = mode.kind !== "retire";
  const pending = action.pending === "file";

  const file = () => {
    switch (mode.kind) {
      case "new":
        return skillsApi.propose({ kind: "new", name: name.trim(), scope, ...text });
      case "edit":
        return skillsApi.propose({
          kind: "edit",
          skillId: mode.skill.id,
          description: text.description,
          body: text.body,
          rationale: text.rationale,
        });
      case "retire":
        return skillsApi.propose({
          kind: "retire",
          skillId: mode.skill.id,
          rationale: text.rationale,
        });
      case "revise":
        return skillsApi.revise(mode.proposal.summary.id, text);
    }
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const filed = await action.run("file", file);
    if (filed !== null) onFiled(filed);
  };

  return (
    <form className="flex flex-col gap-4" onSubmit={(event) => void submit(event)}>
      <div className="flex flex-col gap-1">
        <h2 className="font-semibold text-xl">{HEADING[mode.kind]}</h2>
        <p className="text-muted-foreground text-sm">
          {mode.kind === "revise"
            ? "Votes on the current text stay as history and stop counting. Voters are asked again."
            : "It goes into use once enough people vote for it. Nothing reaches a session before that."}
        </p>
      </div>

      {mode.kind === "new" ? (
        <div className="flex flex-wrap gap-3">
          <label className="flex min-w-48 flex-1 flex-col gap-1.5 text-sm">
            <span className="font-medium">Name</span>
            <Input
              required
              placeholder="deploy-checklist"
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </label>
          <div className="flex flex-col gap-1.5 text-sm">
            <span id="new-skill-scope" className="font-medium">
              Who gets it
            </span>
            <Select value={scope} onValueChange={(value) => value !== null && setScope(value)}>
              <SelectTrigger aria-labelledby="new-skill-scope" className="min-w-44">
                <SelectValue>{skillScopeLabel(scope)}</SelectValue>
              </SelectTrigger>
              <SelectPopup>
                {scopes.map((option) => (
                  <SelectItem key={option} value={option}>
                    {skillScopeLabel(option)}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
          </div>
        </div>
      ) : null}

      {writesBody ? (
        <>
          <label className="flex flex-col gap-1.5 text-sm">
            <span className="font-medium">Description</span>
            <span className="text-muted-foreground text-xs">
              One line. Agents read it to decide when to use the skill.
            </span>
            <Input
              required
              value={text.description}
              onChange={(event) => setText({ ...text, description: event.target.value })}
            />
          </label>
          <label className="flex flex-col gap-1.5 text-sm">
            <span className="font-medium">Instructions</span>
            <span className="text-muted-foreground text-xs">
              The SKILL.md body, in Markdown. {text.body.length.toLocaleString()} of{" "}
              {MAX_BODY.toLocaleString()} characters.
            </span>
            <Textarea
              required
              rows={14}
              maxLength={MAX_BODY}
              value={text.body}
              onChange={(event) => setText({ ...text, body: event.target.value })}
            />
          </label>
        </>
      ) : null}

      <label className="flex flex-col gap-1.5 text-sm">
        <span className="font-medium">Why</span>
        <Textarea
          required
          rows={3}
          placeholder={
            mode.kind === "retire" ? "What replaced it, or why it no longer helps" : undefined
          }
          value={text.rationale}
          onChange={(event) => setText({ ...text, rationale: event.target.value })}
        />
      </label>

      {action.errorFor("file") === null ? null : (
        <p role="alert" className="text-destructive-foreground text-sm">
          {action.errorFor("file")}
        </p>
      )}
      <div className="flex gap-2">
        <Button type="submit" disabled={pending}>
          {pending ? <Spinner /> : null}
          {SUBMIT[mode.kind]}
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
