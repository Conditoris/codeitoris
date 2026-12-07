/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { CodeitorisStatus } from "@conditoris/client/localApi";
import type { SessionView } from "@conditoris/client/schemas";

export interface NoticeToast {
  readonly id: string;
  readonly title: string;
  readonly description: string;
}

/** One toast per sign-in on another machine, oldest first, skipping ones already shown. */
export function noticeToasts(
  notices: ReadonlyArray<SessionView>,
  shown: ReadonlySet<string>,
  formatTime: (iso: string) => string,
): ReadonlyArray<NoticeToast> {
  return notices
    .filter((notice) => !shown.has(notice.id))
    .toSorted((left, right) => left.createdAt.localeCompare(right.createdAt))
    .map((notice) => ({
      id: notice.id,
      title: `New sign-in on ${notice.deviceLabel}`,
      description:
        `${notice.member.displayName} signed in to Codeitoris on ${notice.deviceLabel} at ${formatTime(notice.createdAt)}.` +
        (notice.revokedAt == null
          ? " If that wasn't you, sign that machine out from the Codeitoris page."
          : " That machine has since signed out."),
    }));
}

/** The newest notice time, which marks every notice up to it as read. */
export function latestNoticeTime(notices: ReadonlyArray<SessionView>): string | null {
  return notices.reduce<string | null>(
    (latest, notice) => (latest === null || notice.createdAt > latest ? notice.createdAt : latest),
    null,
  );
}

/** The reason to show when the backend has just ended this machine's session, once. */
export function sessionEndedNow(
  previous: CodeitorisStatus | null,
  next: CodeitorisStatus | null,
): string | null {
  if (previous?.account.state !== "signed-in") return null;
  if (next?.account.state !== "signed-out") return null;
  return next.account.endedReason;
}
