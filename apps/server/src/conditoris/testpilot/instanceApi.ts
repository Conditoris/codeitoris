/**
 * The game client routes the backend may call through the bridge. The backend applies the same
 * rule before it sends a call (`InstanceApi.kt`), and this copy stops a call it did not send.
 * Streams and `/frame` are never proxied for the backend.
 */
const GET_ROUTES: ReadonlySet<string> = new Set([
  "/health",
  "/state",
  "/texts",
  "/buttons",
  "/blocks",
  "/surface",
]);

const POST_ROUTES: ReadonlySet<string> = new Set([
  "/chat",
  "/look",
  "/lookAt",
  "/move",
  "/walkTo",
  "/hotbar",
  "/use",
  "/attack",
  "/interactEntity",
  "/key",
  "/perspective",
  "/fish",
  "/click",
  "/close",
  "/button",
  "/screenshot",
  "/map",
  "/pathPreview",
  "/connect",
  "/disconnect",
]);

// No %, so nothing arrives encoded, and no / or \, so nothing reaches another route.
const QUERY = /^[A-Za-z0-9_.,=&-]*$/;

/** Why `method path` may not reach the client, or null when it may. */
export function routeRefusal(method: string, path: string): string | null {
  const queryAt = path.indexOf("?");
  const route = queryAt === -1 ? path : path.slice(0, queryAt);
  const query = queryAt === -1 ? "" : path.slice(queryAt + 1);
  const routes = method === "GET" ? GET_ROUTES : method === "POST" ? POST_ROUTES : null;
  if (routes === null) return "`method` is GET or POST.";
  if (!routes.has(route)) {
    return `${method} ${route} is not a TestPilot route. ${method} takes ${[...routes].toSorted().join(", ")}.`;
  }
  if (!QUERY.test(query)) {
    return "The query may hold only letters, digits and _ . , = & -, with no encoding.";
  }
  return null;
}
