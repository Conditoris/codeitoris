const ICONS = "conditoris/brand/icons";

const DESKTOP_AND_WEB_ICONS = {
  MacIconPng: `${ICONS}/codeitoris-macos-1024.png`,
  DesktopIconPng: `${ICONS}/codeitoris-macos-1024.png`,
  LinuxIconPng: `${ICONS}/codeitoris-universal-1024.png`,
  WindowsIconIco: `${ICONS}/codeitoris-windows.ico`,
  WebFaviconIco: `${ICONS}/codeitoris-web-favicon.ico`,
  WebFavicon16Png: `${ICONS}/codeitoris-web-favicon-16x16.png`,
  WebFavicon32Png: `${ICONS}/codeitoris-web-favicon-32x32.png`,
  WebAppleTouchIconPng: `${ICONS}/codeitoris-web-apple-touch-180.png`,
  WebIcon192Png: `${ICONS}/codeitoris-web-icon-192x192.png`,
  WebIcon512Png: `${ICONS}/codeitoris-web-icon-512x512.png`,
} as const;

const BRANDS = ["production", "nightly", "development"] as const;

/**
 * Points upstream's desktop and web icon paths at the Codeitoris icons, for every channel.
 * Mobile and Icon Composer sources keep upstream's paths: Codeitoris ships neither.
 */
export function withCodeitorisBrandAssets<Paths extends Record<string, string>>(
  paths: Paths,
): { readonly [Key in keyof Paths]: string } {
  const overridden: Record<string, string> = { ...paths };
  for (const brand of BRANDS) {
    for (const [asset, path] of Object.entries(DESKTOP_AND_WEB_ICONS)) {
      const key = `${brand}${asset}`;
      if (key in overridden) overridden[key] = path;
    }
  }
  return overridden as { readonly [Key in keyof Paths]: string };
}
