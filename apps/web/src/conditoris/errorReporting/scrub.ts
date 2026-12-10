import type { Breadcrumb, ErrorEvent } from "@sentry/browser";

const REDACTED = "<redacted>";

const REPLACEMENTS: ReadonlyArray<readonly [RegExp, string]> = [
  // home folders name the person, on Windows, Linux and macOS, in either slash style
  [/\b([a-z]:[\\/]+users[\\/]+)[^\\/\s"'`]+/gi, "$1<user>"],
  [/(^|[^\w.-])([\\/]+(?:home|users)[\\/]+)[^\\/\s"'`]+/gi, "$1$2<user>"],
  [/\b(bearer|basic|token)\s+[A-Za-z0-9._~+/=-]{8,}/gi, `$1 ${REDACTED}`],
  [/\b([a-z][a-z0-9+.-]*:\/\/)[^\s/@]+@/gi, `$1${REDACTED}@`],
  [
    /\b([\w.-]*(?:password|passwd|secret|token|api[_-]?key|session|cookie|authorization|dsn|credential)[\w.-]*)(\s*[:=]\s*)("[^"]*"|'[^']*'|\S+)/gi,
    `$1$2${REDACTED}`,
  ],
  [/\b([A-Z][A-Z0-9_]{2,})=(\S+)/g, `$1=${REDACTED}`],
  [/[\w.+-]+@[\w-]+(?:\.[\w-]+)*\.[A-Za-z]{2,}\b/g, "<email>"],
  [/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, "<id>"],
  [/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, "<address>"],
  [/\b(?=[A-Za-z_-]*[0-9])[A-Za-z0-9_-]{32,}\b/g, REDACTED],
];

const SENSITIVE_KEY =
  /password|passwd|secret|token|key|session|cookie|authorization|auth|dsn|credential|address|email|user|member|body|query|variable/i;

// Console lines and typed input can carry anything the app or the person wrote, should any integration add them.
const DROPPED_BREADCRUMBS = new Set(["console", "ui.input"]);

const KEPT_TAGS = new Set(["environment", "release", "app.stage"]);

export function redactText(text: string): string;
export function redactText(text: string | undefined): string | undefined;
export function redactText(text: string | undefined): string | undefined {
  if (text === undefined) return undefined;
  return REPLACEMENTS.reduce(
    (value, [pattern, replacement]) => value.replace(pattern, replacement),
    text,
  );
}

/** Keeps the scheme, host and path of a URL, with ids in the path redacted. */
export function scrubUrl(url: string | undefined): string | undefined {
  if (url === undefined) return undefined;
  const withoutQuery = url.split(/[?#]/, 1)[0] ?? "";
  return redactText(withoutQuery);
}

function scrubValue(value: unknown): unknown {
  if (typeof value === "string") return redactText(value);
  if (Array.isArray(value)) return value.map(scrubValue);
  if (value !== null && typeof value === "object")
    return scrubRecord(value as Record<string, unknown>);
  return value;
}

function scrubRecord(record: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(record)
      .filter(([key]) => !SENSITIVE_KEY.test(key))
      .map(([key, value]) => [key, scrubValue(value)]),
  );
}

/**
 * A frame's file as Sentry can still match it to a source map: the path of a page URL, or the file name
 * alone for anything on disk, where the folders above it can name the person.
 */
export function scrubFramePath(path: string): string {
  const bare = path.split(/[?#]/, 1)[0] ?? "";
  const page = /^(?!file:)[a-z][a-z0-9+.-]*:\/\/[^/]*(\/.*)$/i.exec(bare);
  if (page?.[1] !== undefined) return `app://${redactText(page[1])}`;
  const name = bare.split(/[\\/]/).pop() ?? "";
  return `app:///${redactText(name)}`;
}

/** The `beforeSend` of the app: no person, no request detail beyond its path, and no credential or id in any text. */
export function scrubEvent(event: ErrorEvent): ErrorEvent {
  // null, rather than absent, tells Sentry not to fill in the sender's address
  event.user = { ip_address: null };
  delete event.server_name;
  if (event.request) {
    const url = scrubUrl(event.request.url);
    event.request = url === undefined ? {} : { url };
  }
  if (event.tags) {
    event.tags = Object.fromEntries(
      Object.entries(event.tags)
        .filter(([key]) => KEPT_TAGS.has(key))
        .map(([key, value]) => [key, typeof value === "string" ? redactText(value) : value]),
    );
  }
  if (event.extra) event.extra = scrubRecord(event.extra);
  if (event.contexts) {
    event.contexts = Object.fromEntries(
      Object.entries(event.contexts).map(([key, value]) => [
        key,
        value ? scrubRecord(value) : value,
      ]),
    );
  }
  if (event.message) event.message = redactText(event.message);
  for (const exception of event.exception?.values ?? []) {
    if (exception.value !== undefined) exception.value = redactText(exception.value);
    for (const frame of exception.stacktrace?.frames ?? []) {
      if (frame.filename !== undefined) frame.filename = scrubFramePath(frame.filename);
      if (frame.abs_path !== undefined) frame.abs_path = scrubFramePath(frame.abs_path);
      delete frame.vars;
    }
  }
  if (event.breadcrumbs) {
    event.breadcrumbs = event.breadcrumbs.flatMap((breadcrumb) => {
      const kept = scrubBreadcrumb(breadcrumb);
      return kept ? [kept] : [];
    });
  }
  return event;
}

/** The `beforeBreadcrumb` of the app: drops console lines and typed input, and strips the rest. */
export function scrubBreadcrumb(breadcrumb: Breadcrumb): Breadcrumb | null {
  if (breadcrumb.category && DROPPED_BREADCRUMBS.has(breadcrumb.category)) return null;
  const scrubbed: Breadcrumb = { ...breadcrumb };
  if (breadcrumb.message !== undefined) scrubbed.message = redactText(breadcrumb.message);
  if (breadcrumb.data) {
    scrubbed.data = Object.fromEntries(
      Object.entries(breadcrumb.data)
        .filter(([key]) => !SENSITIVE_KEY.test(key))
        .map(([key, value]) => [
          key,
          key === "url" || key === "from" || key === "to"
            ? scrubUrl(String(value))
            : scrubValue(value),
        ]),
    );
  }
  return scrubbed;
}
