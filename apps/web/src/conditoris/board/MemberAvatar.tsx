import type { TaskMemberView } from "@conditoris/client/board";

import { cn } from "~/lib/utils";

import { initials } from "./boardModel";

// Dark fill with a light text of the same hue, so each pair passes 4.5:1 in both themes.
const TONES = [
  "bg-teal-900 text-teal-100",
  "bg-violet-900 text-violet-100",
  "bg-orange-900 text-orange-100",
  "bg-blue-900 text-blue-100",
  "bg-rose-900 text-rose-100",
  "bg-emerald-900 text-emerald-100",
];

function toneOf(id: string) {
  let hash = 0;
  for (const char of id) hash = (hash * 31 + char.charCodeAt(0)) | 0;
  return TONES[Math.abs(hash) % TONES.length]!;
}

/** A member's initials in a round chip whose colour stays the same for that member. */
export function MemberAvatar({
  member,
  className,
}: {
  readonly member: TaskMemberView;
  readonly className?: string;
}) {
  return (
    <span
      aria-hidden
      className={cn(
        "flex size-5.5 shrink-0 items-center justify-center rounded-full text-3xs font-semibold",
        toneOf(member.id),
        className,
      )}
    >
      {initials(member.name)}
    </span>
  );
}
