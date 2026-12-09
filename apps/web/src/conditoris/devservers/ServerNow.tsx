/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import { shortSha } from "./devServerModel";
import type { SnapshotView } from "./devServerSchemas";
import { FoldedList } from "./StateReports";

/** What the backend sees on the server right now, beside what earlier leases reported. */
export function ServerNow({ now }: { readonly now: SnapshotView }) {
  const plugins = now.plugins ?? [];
  return (
    <div className="flex flex-col gap-2.5">
      <dl className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm">
        <dt className="text-muted-foreground">Mode</dt>
        <dd>{now.mode === "local" ? "Local, on what is in its volume" : "Image"}</dd>
        <dt className="text-muted-foreground">Image</dt>
        <dd className="break-all font-mono text-xs leading-5">{now.image}</dd>
        {now.trackedImage == null || now.trackedImage === now.image ? null : (
          <>
            <dt className="text-muted-foreground">Tracks</dt>
            <dd className="break-all font-mono text-xs leading-5">{now.trackedImage}</dd>
          </>
        )}
        <dt className="text-muted-foreground">Heartbeat</dt>
        <dd className={now.heartbeat == null ? "text-muted-foreground" : "break-words"}>
          {now.heartbeat ?? "None heard"}
        </dd>
      </dl>
      {plugins.length === 0 && now.pluginsUnread == null ? (
        <p className="text-muted-foreground text-sm">No plugin jars in plugins/.</p>
      ) : (
        <FoldedList
          label="Plugin jars"
          mono
          items={plugins.map((file) => `${file.path}  ${shortSha(file.sha256)}`)}
        />
      )}
      {now.pluginsUnread == null ? null : (
        <p className="text-muted-foreground text-xs">{now.pluginsUnread}</p>
      )}
    </div>
  );
}
