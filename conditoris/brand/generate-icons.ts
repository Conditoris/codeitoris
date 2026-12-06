// @effect-diagnostics nodeBuiltinImport:off - A generator run by hand, with no Effect runtime.
// Placeholder icon set until Codeitoris has a designed one. Rerun after editing the SVG:
// `vp run --filter @conditoris/fork icons`.
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";

import sharp from "sharp";

const OUTPUT_DIR = NodePath.join(import.meta.dirname, "icons");

const BACKGROUND = "#1d2230";
const MARK = "#f4f1ea";
const ACCENT = "#e9a23b";

function iconSvg(inset: number): string {
  const size = 1024 - inset * 2;
  const radius = Math.round(size * 0.225);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
  <rect x="${inset}" y="${inset}" width="${size}" height="${size}" rx="${radius}" fill="${BACKGROUND}"/>
  <g transform="translate(512 512) scale(${size / 1024}) translate(-512 -512)">
    <path d="M 690 330 A 255 255 0 1 0 690 694" fill="none" stroke="${MARK}" stroke-width="118" stroke-linecap="round"/>
    <rect x="600" y="452" width="120" height="120" rx="22" fill="${ACCENT}"/>
  </g>
</svg>`;
}

const FULL_BLEED = iconSvg(0);
// macOS draws app icons on an 824px grid inside the 1024px canvas.
const MAC_GRID = iconSvg(100);

async function png(svg: string, size: number): Promise<Buffer> {
  return sharp(Buffer.from(svg)).resize(size, size).png({ compressionLevel: 9 }).toBuffer();
}

// ICO entries may hold PNG data; every Windows version Electron supports reads them.
function ico(images: ReadonlyArray<{ readonly size: number; readonly data: Buffer }>): Buffer {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  const directory = Buffer.alloc(16 * images.length);
  let offset = header.length + directory.length;
  images.forEach(({ size, data }, index) => {
    const entry = index * 16;
    directory.writeUInt8(size >= 256 ? 0 : size, entry);
    directory.writeUInt8(size >= 256 ? 0 : size, entry + 1);
    directory.writeUInt8(0, entry + 2);
    directory.writeUInt8(0, entry + 3);
    directory.writeUInt16LE(1, entry + 4);
    directory.writeUInt16LE(32, entry + 6);
    directory.writeUInt32LE(data.length, entry + 8);
    directory.writeUInt32LE(offset, entry + 12);
    offset += data.length;
  });
  return Buffer.concat([header, directory, ...images.map((image) => image.data)]);
}

async function icoOf(sizes: ReadonlyArray<number>): Promise<Buffer> {
  return ico(
    await Promise.all(sizes.map(async (size) => ({ size, data: await png(FULL_BLEED, size) }))),
  );
}

const outputs: ReadonlyArray<readonly [string, () => Promise<Buffer | string>]> = [
  ["codeitoris.svg", async () => FULL_BLEED],
  ["codeitoris-macos-1024.png", () => png(MAC_GRID, 1024)],
  ["codeitoris-universal-1024.png", () => png(FULL_BLEED, 1024)],
  ["codeitoris-windows.ico", () => icoOf([16, 24, 32, 48, 64, 128, 256])],
  ["codeitoris-web-favicon.ico", () => icoOf([16, 32, 48])],
  ["codeitoris-web-favicon-16x16.png", () => png(FULL_BLEED, 16)],
  ["codeitoris-web-favicon-32x32.png", () => png(FULL_BLEED, 32)],
  ["codeitoris-web-apple-touch-180.png", () => png(FULL_BLEED, 180)],
  ["codeitoris-web-icon-192x192.png", () => png(FULL_BLEED, 192)],
  ["codeitoris-web-icon-512x512.png", () => png(FULL_BLEED, 512)],
];

await NodeFSP.mkdir(OUTPUT_DIR, { recursive: true });
for (const [name, render] of outputs) {
  await NodeFSP.writeFile(NodePath.join(OUTPUT_DIR, name), await render());
}
