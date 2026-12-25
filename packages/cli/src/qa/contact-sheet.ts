import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';

export interface ContactSheetTile {
  label: string;
  passed: boolean;
  warning?: boolean;
  width: number;
  height: number;
  rgba: Uint8Array;
}

export interface ContactSheetOptions {
  outPath: string;
  tiles: ContactSheetTile[];
  columns?: number;
  tileWidth?: number;
  tileHeight?: number;
  padding?: number;
  border?: number;
}

/** Compact 3x5 uppercase/digit/symbol bitmap font for crisp zero-dependency PNG labels. */
const FONT_3X5: Record<string, string[]> = {
  '0': ['111', '101', '101', '101', '111'],
  '1': ['010', '110', '010', '010', '111'],
  '2': ['111', '001', '111', '100', '111'],
  '3': ['111', '001', '111', '001', '111'],
  '4': ['101', '101', '111', '001', '001'],
  '5': ['111', '100', '111', '001', '111'],
  '6': ['111', '100', '111', '101', '111'],
  '7': ['111', '001', '001', '010', '010'],
  '8': ['111', '101', '111', '101', '111'],
  '9': ['111', '101', '111', '001', '111'],
  A: ['010', '101', '111', '101', '101'],
  B: ['110', '101', '110', '101', '110'],
  C: ['111', '100', '100', '100', '111'],
  D: ['110', '101', '101', '101', '110'],
  E: ['111', '100', '110', '100', '111'],
  F: ['111', '100', '110', '100', '100'],
  G: ['111', '100', '101', '101', '111'],
  H: ['101', '101', '111', '101', '101'],
  I: ['111', '010', '010', '010', '111'],
  J: ['001', '001', '001', '101', '111'],
  K: ['101', '101', '110', '101', '101'],
  L: ['100', '100', '100', '100', '111'],
  M: ['101', '111', '111', '101', '101'],
  N: ['111', '101', '101', '101', '101'],
  O: ['111', '101', '101', '101', '111'],
  P: ['111', '101', '111', '100', '100'],
  Q: ['111', '101', '101', '111', '001'],
  R: ['110', '101', '110', '101', '101'],
  S: ['111', '100', '111', '001', '111'],
  T: ['111', '010', '010', '010', '010'],
  U: ['101', '101', '101', '101', '111'],
  V: ['101', '101', '101', '101', '010'],
  W: ['101', '101', '111', '111', '101'],
  X: ['101', '101', '010', '101', '101'],
  Y: ['101', '101', '010', '010', '010'],
  Z: ['111', '001', '010', '100', '111'],
  '-': ['000', '000', '111', '000', '000'],
  '_': ['000', '000', '000', '000', '111'],
  '.': ['000', '000', '000', '000', '010'],
  ':': ['000', '010', '000', '010', '000'],
  '/': ['001', '001', '010', '100', '100'],
  '>': ['100', '010', '001', '010', '100'],
  ' ': ['000', '000', '000', '000', '000'],
};

function setPx(data: Buffer, w: number, h: number, x: number, y: number, r: number, g: number, b: number, a = 255): void {
  if (x < 0 || y < 0 || x >= w || y >= h) return;
  const i = (y * w + x) * 4;
  if (a >= 255) {
    data[i] = r;
    data[i + 1] = g;
    data[i + 2] = b;
    data[i + 3] = 255;
  } else {
    const al = a / 255;
    data[i] = Math.round(data[i]! * (1 - al) + r * al);
    data[i + 1] = Math.round(data[i + 1]! * (1 - al) + g * al);
    data[i + 2] = Math.round(data[i + 2]! * (1 - al) + b * al);
    data[i + 3] = 255;
  }
}

function fillRect(
  data: Buffer,
  cw: number,
  ch: number,
  x0: number,
  y0: number,
  rw: number,
  rh: number,
  r: number,
  g: number,
  b: number,
  a = 255,
): void {
  const xEnd = Math.min(cw, x0 + rw);
  const yEnd = Math.min(ch, y0 + rh);
  for (let y = Math.max(0, y0); y < yEnd; y++) {
    for (let x = Math.max(0, x0); x < xEnd; x++) {
      setPx(data, cw, ch, x, y, r, g, b, a);
    }
  }
}

function drawText(
  data: Buffer,
  cw: number,
  ch: number,
  text: string,
  startX: number,
  startY: number,
  scale: number,
  r: number,
  g: number,
  b: number,
): void {
  const upper = text.toUpperCase();
  let cx = startX;
  for (let i = 0; i < upper.length; i++) {
    const glyph = FONT_3X5[upper[i]!] ?? FONT_3X5[' ']!;
    for (let row = 0; row < 5; row++) {
      const line = glyph[row]!;
      for (let col = 0; col < 3; col++) {
        if (line[col] === '1') {
          fillRect(data, cw, ch, cx + col * scale, startY + row * scale, scale, scale, r, g, b, 255);
        }
      }
    }
    cx += 4 * scale;
  }
}

function blitDownscaled(
  dst: Buffer,
  dstW: number,
  dstH: number,
  ox: number,
  oy: number,
  tw: number,
  th: number,
  src: Uint8Array,
  srcW: number,
  srcH: number,
): void {
  // Clean 2x2-style bilinear box sampling for crisp thumbnails
  const sxRatio = srcW / tw;
  const syRatio = srcH / th;
  for (let ty = 0; ty < th; ty++) {
    const sy0 = Math.floor(ty * syRatio);
    const sy1 = Math.min(srcH - 1, Math.max(sy0, Math.floor((ty + 1) * syRatio) - 1));
    for (let tx = 0; tx < tw; tx++) {
      const sx0 = Math.floor(tx * sxRatio);
      const sx1 = Math.min(srcW - 1, Math.max(sx0, Math.floor((tx + 1) * sxRatio) - 1));

      let r = 0;
      let g = 0;
      let b = 0;
      let n = 0;
      // Sample up to 2x2 points inside the source footprint for speed & quality
      const xs = sx1 > sx0 ? [sx0, sx1] : [sx0];
      const ys = sy1 > sy0 ? [sy0, sy1] : [sy0];
      for (const y of ys) {
        for (const x of xs) {
          const si = (y * srcW + x) * 4;
          r += src[si]!;
          g += src[si + 1]!;
          b += src[si + 2]!;
          n += 1;
        }
      }
      setPx(dst, dstW, dstH, ox + tx, oy + ty, Math.round(r / n), Math.round(g / n), Math.round(b / n), 255);
    }
  }
}

/**
 * Generates a crisp contact-sheet PNG summarizing all sampled scenes, beats, and transition midpoints.
 * Zero native dependencies (pure `pngjs`).
 */
export function generateContactSheet(opts: ContactSheetOptions): {
  outPath: string;
  width: number;
  height: number;
  tileCount: number;
} {
  const tw = opts.tileWidth ?? 320;
  const th = opts.tileHeight ?? 180;
  const pad = opts.padding ?? 14;
  const border = opts.border ?? 3;
  const labelH = 22;
  const cols = opts.columns ?? Math.min(4, Math.max(1, Math.ceil(Math.sqrt(opts.tiles.length))));
  const rows = Math.max(1, Math.ceil(opts.tiles.length / cols));

  const headerH = 38;
  const cellW = tw + border * 2;
  const cellH = th + border * 2 + labelH;
  const canvasW = pad + cols * (cellW + pad);
  const canvasH = headerH + pad + rows * (cellH + pad);

  const png = new PNG({ width: canvasW, height: canvasH });
  const data = png.data;

  // Background fill (#0b0f18)
  for (let i = 0; i < data.length; i += 4) {
    data[i] = 11;
    data[i + 1] = 15;
    data[i + 2] = 24;
    data[i + 3] = 255;
  }

  const passCount = opts.tiles.filter((t) => t.passed).length;
  const failCount = opts.tiles.length - passCount;
  const headerText = `CHANGEPPT QA CONTACT SHEET  ${passCount}/${opts.tiles.length} PASS${failCount > 0 ? `  ${failCount} FAIL` : ''}`;
  drawText(data, canvasW, canvasH, headerText, pad, 12, 2, failCount > 0 ? 248 : 191, failCount > 0 ? 113 : 219, failCount > 0 ? 113 : 254);

  for (let i = 0; i < opts.tiles.length; i++) {
    const tile = opts.tiles[i]!;
    const col = i % cols;
    const row = Math.floor(i / cols);
    const x = pad + col * (cellW + pad);
    const y = headerH + pad + row * (cellH + pad);

    // Status border: emerald pass / amber warn / crimson fail
    const [br, bg, bb] = !tile.passed
      ? [239, 68, 68]
      : tile.warning
        ? [245, 158, 11]
        : [34, 197, 94];

    fillRect(data, canvasW, canvasH, x, y, cellW, cellH, br, bg, bb, 255);
    fillRect(data, canvasW, canvasH, x + border, y + border, tw, th, 6, 8, 14, 255);

    blitDownscaled(data, canvasW, canvasH, x + border, y + border, tw, th, tile.rgba, tile.width, tile.height);

    // Label strip
    const labelY = y + border + th;
    fillRect(data, canvasW, canvasH, x + border, labelY, tw, labelH, 16, 22, 36, 255);
    const badge = tile.passed ? 'OK' : 'FAIL';
    const maxChars = Math.max(4, Math.floor((tw - 58) / 8));
    const trimmed = `${String(i + 1).padStart(2, '0')} ${tile.label}`.slice(0, maxChars);
    drawText(data, canvasW, canvasH, trimmed, x + border + 8, labelY + 6, 2, 226, 232, 240);
    drawText(data, canvasW, canvasH, badge, x + border + tw - (badge.length * 8 + 8), labelY + 6, 2, br, bg, bb);
  }

  fs.mkdirSync(path.dirname(opts.outPath), { recursive: true });
  fs.writeFileSync(opts.outPath, PNG.sync.write(png));
  return { outPath: opts.outPath, width: canvasW, height: canvasH, tileCount: opts.tiles.length };
}

export interface Preview480Options {
  outPath: string;
  tiles: ContactSheetTile[];
  padding?: number;
}

/**
 * Generates an exact 480px-wide vertical preview strip of sampled scene frames.
 * Used for auditorium / back-of-room / small-window readability inspection (aesthetic rule Q3).
 */
export function generate480pxPreviewStrip(opts: Preview480Options): {
  outPath: string;
  width: number;
  height: number;
  tileCount: number;
} {
  const canvasW = 480;
  const pad = opts.padding ?? 12;
  const border = 2;
  const tw = canvasW - pad * 2 - border * 2; // 452px image width inside 480px strip
  const th = Math.round((tw * 9) / 16); // 254px (16:9)
  const labelH = 20;
  const headerH = 30;
  const cellW = tw + border * 2;
  const cellH = th + border * 2 + labelH;
  const count = Math.max(1, opts.tiles.length);
  const canvasH = headerH + pad + count * (cellH + pad);

  const png = new PNG({ width: canvasW, height: canvasH });
  const data = png.data;

  // Dark matte backdrop (#0b0f18)
  for (let i = 0; i < data.length; i += 4) {
    data[i] = 11;
    data[i + 1] = 15;
    data[i + 2] = 24;
    data[i + 3] = 255;
  }

  const headerText = `480PX READABILITY PREVIEW  ${opts.tiles.length} SCENE`;
  drawText(data, canvasW, canvasH, headerText, pad, 10, 2, 191, 219, 254);

  for (let i = 0; i < opts.tiles.length; i++) {
    const tile = opts.tiles[i]!;
    const x = pad;
    const y = headerH + pad + i * (cellH + pad);
    const [br, bg, bb] = !tile.passed
      ? [239, 68, 68]
      : tile.warning
        ? [245, 158, 11]
        : [51, 65, 85];

    fillRect(data, canvasW, canvasH, x, y, cellW, cellH, br, bg, bb, 255);
    fillRect(data, canvasW, canvasH, x + border, y + border, tw, th, 6, 8, 14, 255);
    blitDownscaled(data, canvasW, canvasH, x + border, y + border, tw, th, tile.rgba, tile.width, tile.height);

    const labelY = y + border + th;
    fillRect(data, canvasW, canvasH, x + border, labelY, tw, labelH, 16, 22, 36, 255);
    const maxChars = Math.max(6, Math.floor((tw - 16) / 8));
    const label = `${String(i + 1).padStart(2, '0')} ${tile.label}`.slice(0, maxChars);
    drawText(data, canvasW, canvasH, label, x + border + 8, labelY + 5, 2, 226, 232, 240);
  }

  fs.mkdirSync(path.dirname(opts.outPath), { recursive: true });
  fs.writeFileSync(opts.outPath, PNG.sync.write(png));
  return { outPath: opts.outPath, width: canvasW, height: canvasH, tileCount: opts.tiles.length };
}
