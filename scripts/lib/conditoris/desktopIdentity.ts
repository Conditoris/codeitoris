const APP_NAME = "Codeitoris";
const UPSTREAM_APP_NAME = "T3 Code";

export const DESKTOP_APP_ID = "io.github.conditoris.codeitoris";
export const DESKTOP_SCHEMES = ["codeitoris", "codeitoris-dev"] as const;
export const DESKTOP_REPOSITORY = "Conditoris/codeitoris";

const UPSTREAM_SCHEMES = new Set(["t3code", "t3code-dev"]);

type BuildConfig = Record<string, unknown>;

function renameStrings(value: unknown): unknown {
  if (typeof value === "string") {
    return value.replaceAll(UPSTREAM_APP_NAME, APP_NAME).replaceAll("T3-Code", APP_NAME);
  }
  if (Array.isArray(value)) return value.map(renameStrings);
  if (value !== null && typeof value === "object" && value.constructor === Object) {
    return Object.fromEntries(
      Object.entries(value).map(([key, entry]) => [key, renameStrings(entry)]),
    );
  }
  return value;
}

function ownProtocols(protocols: unknown): unknown {
  if (!Array.isArray(protocols)) return protocols;
  return protocols.map((protocol: { schemes?: ReadonlyArray<string> }) =>
    protocol.schemes?.some((scheme) => UPSTREAM_SCHEMES.has(scheme))
      ? { ...protocol, schemes: [...DESKTOP_SCHEMES] }
      : protocol,
  );
}

function withPlatform(
  config: BuildConfig,
  platform: string,
  patch: (section: BuildConfig) => BuildConfig,
): BuildConfig {
  const section = config[platform];
  return section && typeof section === "object"
    ? { ...config, [platform]: patch(section as BuildConfig) }
    : config;
}

/**
 * Gives an electron-builder config built by upstream's packaging script the Codeitoris name,
 * app id and deep link schemes. The update feed is left alone: the script already points it at
 * the repository the release runs in.
 */
export function withCodeitorisIdentity(config: BuildConfig): BuildConfig {
  let renamed: BuildConfig = { ...(renameStrings(config) as BuildConfig), appId: DESKTOP_APP_ID };
  for (const platform of ["mac", "linux"]) {
    renamed = withPlatform(renamed, platform, (section) => ({
      ...section,
      protocols: ownProtocols(section.protocols),
    }));
  }
  return withPlatform(renamed, "linux", (linux) => ({
    ...linux,
    executableName: "codeitoris",
    maintainer: `${APP_NAME} <https://github.com/${DESKTOP_REPOSITORY}>`,
  }));
}

interface StagePackage {
  readonly name: string;
  readonly description: string;
  readonly homepage: string;
  readonly author: string;
  readonly build: BuildConfig;
}

/**
 * The staged app's package.json names the install folder, the updater cache folder and the
 * publisher Windows shows, so all of them must differ from an installed T3 Code.
 */
export function withCodeitorisPackage<Package extends StagePackage>(stage: Package): Package {
  return {
    ...stage,
    name: "codeitoris",
    description: `${APP_NAME} is a desktop app for coding agents, built for the Conditoris team.`,
    homepage: `https://github.com/${DESKTOP_REPOSITORY}`,
    author: "Conditoris",
    build: withCodeitorisIdentity(stage.build),
  };
}
