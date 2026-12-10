export interface ErrorReportingConfig {
  readonly dsn: string;
  readonly environment: string;
  readonly release: string;
}

export interface BuildEnv {
  readonly PROD: boolean;
  readonly VITE_CODEITORIS_SENTRY_DSN?: string | undefined;
  readonly VITE_CODEITORIS_SENTRY_ENVIRONMENT?: string | undefined;
}

/**
 * Error reporting is on only in a production build with a DSN baked in at build time. A dev build, or
 * a build without the DSN, sends nothing.
 */
export function errorReportingConfig(env: BuildEnv, version: string): ErrorReportingConfig | null {
  const dsn = env.VITE_CODEITORIS_SENTRY_DSN?.trim();
  if (!env.PROD || !dsn) return null;
  return {
    dsn,
    environment: env.VITE_CODEITORIS_SENTRY_ENVIRONMENT?.trim() || "production",
    release: `codeitoris@${version}`,
  };
}
