/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import { Input } from "~/components/ui/input";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";

import { LEVEL_LABEL, type ScopeChoices, type ScopeDraft, type ScopeLevel } from "./learningScope";

function Picker<Value extends string>({
  id,
  label,
  value,
  options,
  labelOf,
  onChange,
}: {
  readonly id: string;
  readonly label: string;
  readonly value: Value;
  readonly options: ReadonlyArray<Value>;
  readonly labelOf: (value: Value) => string;
  readonly onChange: (value: Value) => void;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <span id={id} className="font-semibold text-sm">
        {label}
      </span>
      <Select value={value} onValueChange={(next) => next !== null && onChange(next)}>
        <SelectTrigger aria-labelledby={id} size="sm">
          <SelectValue>{labelOf(value)}</SelectValue>
        </SelectTrigger>
        <SelectPopup>
          {options.map((option) => (
            <SelectItem key={option} value={option}>
              {labelOf(option)}
            </SelectItem>
          ))}
        </SelectPopup>
      </Select>
    </div>
  );
}

/** Where a learning applies: the level, then the network, repository or paths that level needs. */
export function ScopeFields({
  idPrefix,
  choices,
  draft,
  onChange,
}: {
  readonly idPrefix: string;
  readonly choices: ScopeChoices;
  readonly draft: ScopeDraft;
  readonly onChange: (draft: ScopeDraft) => void;
}) {
  const networkName = (slug: string) =>
    choices.networks.find((network) => network.slug === slug)?.displayName ?? slug;
  return (
    <>
      <Picker<ScopeLevel>
        id={`${idPrefix}-level`}
        label="Who it reaches"
        value={draft.level}
        options={choices.levels}
        labelOf={(level) => LEVEL_LABEL[level]}
        onChange={(level) => onChange({ ...draft, level })}
      />
      {draft.level === "network" ? (
        <Picker
          id={`${idPrefix}-network`}
          label="Network"
          value={draft.network}
          options={choices.networks.map((network) => network.slug)}
          labelOf={networkName}
          onChange={(network) => onChange({ ...draft, network })}
        />
      ) : null}
      {draft.level === "repo" || draft.level === "module" ? (
        <Picker
          id={`${idPrefix}-repo`}
          label="Repository"
          value={draft.repo}
          options={choices.repos}
          labelOf={(repo) => repo}
          onChange={(repo) => onChange({ ...draft, repo })}
        />
      ) : null}
      {draft.level === "module" ? (
        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${idPrefix}-paths`} className="font-semibold text-sm">
            Paths
          </label>
          <Input
            id={`${idPrefix}-paths`}
            placeholder="src/billing/**, docs/*.md"
            value={draft.paths}
            onChange={(event) => onChange({ ...draft, paths: event.target.value })}
          />
          <span className="text-muted-foreground text-xs">
            Globs from the repository root, separated by commas.
          </span>
        </div>
      ) : null}
    </>
  );
}
