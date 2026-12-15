/** What the app calls the global project, which the backend names "Global". */
export const SHARED_CODE = "Shared code";

/** A server project's name as the app shows it. */
export const serverDisplayName = (slug: string, name: string) =>
  slug === "global" ? SHARED_CODE : name;
