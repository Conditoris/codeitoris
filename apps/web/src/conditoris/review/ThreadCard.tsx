/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import { useState } from "react";

import ChatMarkdown from "~/components/ChatMarkdown";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Spinner } from "~/components/ui/spinner";
import { Textarea } from "~/components/ui/textarea";

import { useNow } from "../board/useNow";
import { describeAge } from "../connectionPresentation";
import { useAction } from "../useAction";
import type { ThreadView } from "./githubSchemas";

/**
 * A review thread from GitHub with its replies. Replying and resolving post as the member, through
 * `reply` and `setResolved`; `actBlocked` says why they can't, such as GitHub not set up yet.
 */
export function ThreadCard({
  thread,
  actBlocked,
  reply,
  setResolved,
}: {
  readonly thread: ThreadView;
  readonly actBlocked: string | null;
  readonly reply: (rootCommentId: number, body: string) => Promise<unknown>;
  readonly setResolved: (rootCommentId: number, resolved: boolean) => Promise<unknown>;
}) {
  const now = useNow();
  const action = useAction<"reply" | "resolve">();
  const [replying, setReplying] = useState(false);
  const [text, setText] = useState("");
  // A toggle holds only while the thread stays resolved or open as it was when toggled.
  const [toggled, setToggled] = useState<{ resolved: boolean; collapsed: boolean } | null>(null);
  const collapsed =
    toggled !== null && toggled.resolved === thread.resolved ? toggled.collapsed : thread.resolved;
  const error = action.errorFor("reply") ?? action.errorFor("resolve");

  const send = () => {
    const body = text.trim();
    if (body === "") return;
    void action
      .run("reply", () => reply(thread.rootCommentId, body))
      .then((done) => {
        if (done === null) return;
        setText("");
        setReplying(false);
      });
  };

  return (
    <article
      aria-label={`Review thread on ${thread.path}`}
      className="flex flex-col gap-2 rounded-md border bg-background p-3 text-sm"
    >
      <header className="flex flex-wrap items-center gap-2">
        {thread.resolved ? <Badge variant="success">Resolved</Badge> : null}
        {thread.outdated ? <Badge variant="outline">Outdated</Badge> : null}
        {thread.resolved ? (
          <Button
            size="xs"
            variant="link"
            onClick={() => setToggled({ resolved: thread.resolved, collapsed: !collapsed })}
          >
            {collapsed ? `Show ${thread.comments.length} comments` : "Hide"}
          </Button>
        ) : null}
        <Button
          className="ms-auto"
          size="xs"
          variant="outline"
          disabled={actBlocked !== null || action.pending !== null}
          onClick={() =>
            void action.run("resolve", () => setResolved(thread.rootCommentId, !thread.resolved))
          }
        >
          {action.pending === "resolve" ? <Spinner /> : null}
          {thread.resolved ? "Reopen" : "Resolve"}
        </Button>
      </header>
      {collapsed
        ? null
        : thread.comments.map((comment) => (
            <div key={comment.id} className="flex flex-col gap-0.5">
              <span className="text-xs">
                <span className="font-medium">
                  {comment.author === null ? "Deleted account" : `@${comment.author}`}
                </span>
                <span className="text-muted-foreground">
                  {" "}
                  · {describeAge(comment.createdAt, now)}
                </span>
              </span>
              <div className="min-w-0 text-sm">
                <ChatMarkdown
                  text={comment.body}
                  cwd={undefined}
                  isStreaming={false}
                  parseRawHtml={false}
                  untrustedLinks
                />
              </div>
            </div>
          ))}
      {collapsed ? null : replying ? (
        <div
          className="flex flex-col gap-2"
          onKeyDown={(event) => {
            if (event.key === "Escape") setReplying(false);
            if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) send();
          }}
        >
          <Textarea
            aria-label="Reply"
            placeholder="Reply as yourself on GitHub"
            autoFocus
            value={text}
            disabled={action.pending === "reply"}
            onChange={(event) => setText(event.target.value)}
          />
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              disabled={text.trim() === "" || action.pending !== null}
              onClick={send}
            >
              {action.pending === "reply" ? <Spinner /> : null}
              Reply
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setReplying(false)}>
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex items-center gap-2">
          <Button
            size="xs"
            variant="ghost"
            disabled={actBlocked !== null}
            onClick={() => setReplying(true)}
          >
            Reply
          </Button>
          {actBlocked === null ? null : (
            <span className="text-muted-foreground text-xs">{actBlocked}</span>
          )}
        </div>
      )}
      {error === null ? null : (
        <p role="alert" className="text-destructive-foreground text-xs">
          {error}
        </p>
      )}
    </article>
  );
}
