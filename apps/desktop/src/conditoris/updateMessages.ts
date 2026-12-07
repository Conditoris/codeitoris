const CHECKSUM_MISMATCH = "ERR_CHECKSUM_MISMATCH";
const MAX_CAUSE_DEPTH = 5;

export const CHECKSUM_MISMATCH_MESSAGE =
  "The downloaded update did not match the checksum in the release's update file, so it was not installed. Try the download again. If it fails the same way, download the installer from the release page instead.";

const isChecksumMismatch = (cause: unknown, depth = 0): boolean => {
  if (depth > MAX_CAUSE_DEPTH || typeof cause !== "object" || cause === null) return false;
  const { code, cause: nested } = cause as { readonly code?: unknown; readonly cause?: unknown };
  return code === CHECKSUM_MISMATCH || isChecksumMismatch(nested, depth + 1);
};

/** Upstream shows electron-updater's own error text, which for a hash failure is two SHA-512 digests. */
export const describeDownloadFailure = (upstreamMessage: string, cause: unknown): string =>
  isChecksumMismatch(cause) ? CHECKSUM_MISMATCH_MESSAGE : upstreamMessage;
