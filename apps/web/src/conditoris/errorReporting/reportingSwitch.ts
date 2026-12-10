export interface ReportingClient {
  readonly open: () => Promise<void>;
  readonly close: () => Promise<void>;
}

/**
 * Opens or closes the client to match the "Send error reports" setting. Changes apply one at a time, in
 * order, so flipping the setting quickly never leaves a client open that the setting turned off.
 */
export function reportingSwitch(
  client: ReportingClient,
  wanted: () => boolean,
): () => Promise<void> {
  let open = false;
  let pending: Promise<void> = Promise.resolve();
  return () => {
    pending = pending
      .then(async () => {
        const want = wanted();
        if (want === open) return;
        await (want ? client.open() : client.close());
        open = want;
      })
      .catch(() => undefined);
    return pending;
  };
}
