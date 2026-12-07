import * as Schema from "effect/Schema";

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

export class BackendUrlError extends Schema.TaggedError<BackendUrlError>()("BackendUrlError", {
  reason: Schema.Literals(["empty", "parse", "insecure", "credentials"]),
}) {
  override get message(): string {
    switch (this.reason) {
      case "empty":
        return "No Conditoris backend is set. Add its address in Settings to connect.";
      case "parse":
        return "The Conditoris backend address is not a valid URL.";
      case "insecure":
        return "The Conditoris backend address must use https, except on this machine.";
      case "credentials":
        return "The Conditoris backend address must not contain a user name or password.";
    }
  }
}

/**
 * Reads the backend address a member enters in Settings. The fork ships no default, so a build
 * without one keeps every Conditoris panel empty. Returns the origin and path with no trailing
 * slash, ready to join API paths onto.
 */
export function parseBackendUrl(raw: string): URL | BackendUrlError {
  const trimmed = raw.trim();
  if (trimmed === "") return new BackendUrlError({ reason: "empty" });
  if (!URL.canParse(trimmed)) return new BackendUrlError({ reason: "parse" });
  const url = new URL(trimmed);
  if (url.username !== "" || url.password !== "") {
    return new BackendUrlError({ reason: "credentials" });
  }
  const loopback = url.protocol === "http:" && LOOPBACK_HOSTS.has(url.hostname);
  if (url.protocol !== "https:" && !loopback) return new BackendUrlError({ reason: "insecure" });
  url.search = "";
  url.hash = "";
  url.pathname = url.pathname.replace(/\/+$/, "");
  return url;
}
