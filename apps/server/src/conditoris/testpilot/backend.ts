import { backendEndpoint } from "@conditoris/client/client";

/** This machine's backend session, as the bridge needs it. */
export interface BackendSession {
  readonly baseUrl: URL;
  readonly token: string;
}

export type SessionSource = () => Promise<BackendSession | null>;

const BACKEND_TIMEOUT_MS = 15_000;

/** One call to the backend's `/v1/testpilot` as this machine. Null when it is signed out. */
export async function callBackend(
  session: SessionSource,
  fetchImpl: typeof fetch,
  method: "GET" | "PUT" | "POST",
  path: string,
  body?: unknown,
): Promise<Response | null> {
  const active = await session();
  if (active === null) return null;
  const headers: Record<string, string> = {
    authorization: `Bearer ${active.token}`,
    accept: "application/json, application/problem+json",
  };
  if (body !== undefined) headers["content-type"] = "application/json";
  return fetchImpl(backendEndpoint(active.baseUrl, path), {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(BACKEND_TIMEOUT_MS),
  });
}

/** The backend's `detail` for a refused call, or a plain line with the status. */
export async function refusalOf(response: Response): Promise<string> {
  const body: unknown = await response.json().catch(() => null);
  const detail =
    typeof body === "object" && body !== null && "detail" in body ? body.detail : undefined;
  return typeof detail === "string" && detail !== ""
    ? detail
    : `The backend answered HTTP ${response.status}.`;
}
