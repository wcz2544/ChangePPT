import fs from 'node:fs';
import path from 'node:path';
import subsetFont from 'subset-font';
import { convert as convertFont } from 'fontverter';
import {
  Blob as HbBlob,
  Face as HbFace,
  Font as HbFont,
  Buffer as HbBuffer,
  Feature as HbFeature,
  shape as hbShape,
} from 'harfbuzzjs';

export type FontVoice = 'display' | 'body' | 'mono';

export interface ResolvedFontFile {
  voice: FontVoice;
  filePath: string;
  sourceName: string;
}

export interface FontMetrics {
  unitsPerEm: number;
  ascender: number;
  descender: number;
  lineGap: number;
  ascenderEm: number;
  descenderEm: number;
  lineGapEm: number;
}

export interface EmbeddedFontPayload {
  family: string;
  voice: FontVoice;
  mime: 'font/woff2';
  base64: string;
  byteLength: number;
  sourceName: string;
  metrics: FontMetrics;
}

export interface HarfBuzzVoiceShaper {
  readonly voice: FontVoice;
  readonly metrics: FontMetrics;
  /** Shapes text using HarfBuzz on the subsetted SFNT and returns advance width in em units. */
  measureWidthEm(text: string): number;
  /** Shapes text and returns per-glyph advances in em units (for diagnostics/inspection). */
  shapeAdvancesEm(text: string): Array<{ cluster: number; xAdvanceEm: number; xOffsetEm: number }>;
}

export interface FontSubsetResult {
  fonts: Record<FontVoice, EmbeddedFontPayload>;
  shapers: Record<FontVoice, HarfBuzzVoiceShaper>;
  glyphCount: number;
  voiceGlyphCounts: Record<FontVoice, number>;
  sfntBytes: Record<FontVoice, number>;
}

const DEFAULT_ASCII_CLOSURE =
  ' !"$%&\'()*+,-./0123456789:;<=>?@ABCDEFGHIJKLMNOPQRSTUVWXYZ[\\]^_`abcdefghijklmnopqrstuvwxyz{|}~·—–…°∞×÷±→←↑↓•、，。；：？！（）《》【】「」『』“”‘’¥$';

const VOICE_CANDIDATES: Record<FontVoice, string[]> = {
  display: [
    'NotoSerifSC-VF.ttf',
    'NotoSerifSC-Bold.otf',
    'NotoSerifSC-Regular.otf',
    'SourceHanSerifSC-Bold.otf',
    'NotoSansSC-VF.ttf',
  ],
  body: [
    'NotoSansSC-VF.ttf',
    'NotoSansSC-Regular.otf',
    'SourceHanSansSC-Regular.otf',
  ],
  mono: [
    'consola.ttf',
    'JetBrainsMono-Regular.ttf',
    'CascadiaMono.ttf',
    'Consolas.ttf',
  ],
};

const WINDOWS_FONTS_DIR = 'C:\\Windows\\Fonts';

function tryExistingFile(candidate: string | undefined): string | null {
  if (!candidate) return null;
  try {
    const resolved = path.resolve(candidate);
    if (fs.existsSync(resolved) && fs.statSync(resolved).isFile()) {
      return resolved;
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Portable font resolution order:
 * 1) Explicit path in deck/CLI config
 * 2) Project-local `fonts/` directory
 * 3) `--fonts-dir` CLI flag / `CHANGEPPT_FONTS_DIR` env var
 * 4) OS font fallback (`C:\Windows\Fonts\...`)
 */
export function resolveFontFile(
  voice: FontVoice,
  projectDir: string,
  options?: {
    explicitPath?: string;
    fontsDir?: string;
  },
): ResolvedFontFile {
  const candidates = VOICE_CANDIDATES[voice];

  if (options?.explicitPath) {
    const abs = path.isAbsolute(options.explicitPath)
      ? options.explicitPath
      : path.resolve(projectDir, options.explicitPath);
    const hit = tryExistingFile(abs);
    if (hit) {
      return { voice, filePath: hit, sourceName: path.basename(hit) };
    }
    throw new Error(`Explicit font path for "${voice}" not found: ${abs}`);
  }

  const projectFontsDir = path.join(projectDir, 'fonts');
  for (const name of candidates) {
    const hit = tryExistingFile(path.join(projectFontsDir, name));
    if (hit) return { voice, filePath: hit, sourceName: name };
  }

  const envFontsDir = options?.fontsDir || process.env['CHANGEPPT_FONTS_DIR'];
  if (envFontsDir) {
    for (const name of candidates) {
      const hit = tryExistingFile(path.join(envFontsDir, name));
      if (hit) return { voice, filePath: hit, sourceName: name };
    }
  }

  for (const name of candidates) {
    const hit = tryExistingFile(path.join(WINDOWS_FONTS_DIR, name));
    if (hit) return { voice, filePath: hit, sourceName: name };
  }

  throw new Error(
    `Could not locate a portable font for voice "${voice}". Checked project fonts/, CHANGEPPT_FONTS_DIR, and ${WINDOWS_FONTS_DIR}.`,
  );
}

export function buildGlyphClosure(texts: Iterable<string>): string {
  const chars = new Set<string>();
  for (const ch of DEFAULT_ASCII_CLOSURE) {
    chars.add(ch);
  }
  for (const t of texts) {
    for (const ch of t) {
      if (ch !== '\n' && ch !== '\r' && ch !== '\t') {
        chars.add(ch);
      }
    }
  }
  return Array.from(chars)
    .sort((a, b) => (a.codePointAt(0) ?? 0) - (b.codePointAt(0) ?? 0))
    .join('');
}

function sortUnique(text: string): string {
  const set = new Set<string>();
  for (const ch of text) {
    if (ch !== '\n' && ch !== '\r' && ch !== '\t') set.add(ch);
  }
  return Array.from(set)
    .sort((a, b) => (a.codePointAt(0) ?? 0) - (b.codePointAt(0) ?? 0))
    .join('');
}

function createShaperFromSfnt(voice: FontVoice, sfntBytes: Uint8Array): HarfBuzzVoiceShaper {
  // Keep blob/face/font alive for the lifetime of the shaper closure
  const blob = new HbBlob(sfntBytes);
  const face = new HbFace(blob, 0);
  const font = new HbFont(face);
  const upem = face.upem > 0 ? face.upem : 1000;
  const hExtents = font.hExtents();
  const kernFeature = HbFeature.fromString('kern=1');
  const ligaFeature = HbFeature.fromString('liga=1');
  const features = [kernFeature, ligaFeature].filter((f): f is HbFeature => f !== undefined);

  const metrics: FontMetrics = {
    unitsPerEm: upem,
    ascender: hExtents.ascender,
    descender: hExtents.descender,
    lineGap: hExtents.lineGap,
    ascenderEm: Math.round((hExtents.ascender / upem) * 10000) / 10000,
    descenderEm: Math.round((hExtents.descender / upem) * 10000) / 10000,
    lineGapEm: Math.round((hExtents.lineGap / upem) * 10000) / 10000,
  };

  const widthCache = new Map<string, number>();

  return {
    voice,
    metrics,
    measureWidthEm(text: string): number {
      if (!text) return 0;
      const cached = widthCache.get(text);
      if (cached !== undefined) return cached;
      const buf = new HbBuffer();
      buf.addText(text);
      buf.guessSegmentProperties();
      hbShape(font, buf, features);
      const positions = buf.getGlyphPositions();
      let total = 0;
      for (const p of positions) {
        total += p.xAdvance;
      }
      const em = total / upem;
      widthCache.set(text, em);
      return em;
    },
    shapeAdvancesEm(text: string) {
      if (!text) return [];
      const buf = new HbBuffer();
      buf.addText(text);
      buf.guessSegmentProperties();
      hbShape(font, buf, features);
      const infos = buf.getGlyphInfos();
      const positions = buf.getGlyphPositions();
      const out: Array<{ cluster: number; xAdvanceEm: number; xOffsetEm: number }> = [];
      for (let i = 0; i < positions.length; i++) {
        out.push({
          cluster: infos[i]?.cluster ?? i,
          xAdvanceEm: Math.round(((positions[i]?.xAdvance ?? 0) / upem) * 10000) / 10000,
          xOffsetEm: Math.round(((positions[i]?.xOffset ?? 0) / upem) * 10000) / 10000,
        });
      }
      return out;
    },
  };
}

export async function subsetDeckFonts(
  projectDir: string,
  voiceGlyphsOrTexts: Record<FontVoice, string> | Iterable<string>,
  options?: {
    fontsDir?: string;
    explicit?: Partial<Record<FontVoice, string>>;
  },
): Promise<FontSubsetResult> {
  const isPerVoice =
    !Array.isArray(voiceGlyphsOrTexts) &&
    typeof voiceGlyphsOrTexts === 'object' &&
    voiceGlyphsOrTexts !== null &&
    'display' in voiceGlyphsOrTexts &&
    'body' in voiceGlyphsOrTexts &&
    'mono' in voiceGlyphsOrTexts;

  const sharedClosure = isPerVoice ? '' : buildGlyphClosure(voiceGlyphsOrTexts as Iterable<string>);
  const perVoiceText: Record<FontVoice, string> = isPerVoice
    ? {
        display: sortUnique((voiceGlyphsOrTexts as Record<FontVoice, string>).display),
        body: sortUnique((voiceGlyphsOrTexts as Record<FontVoice, string>).body),
        mono: sortUnique((voiceGlyphsOrTexts as Record<FontVoice, string>).mono),
      }
    : {
        display: sharedClosure,
        body: sharedClosure,
        mono: sharedClosure,
      };

  const voices: FontVoice[] = ['display', 'body', 'mono'];
  const families: Record<FontVoice, string> = {
    display: 'ChangePPT-Display',
    body: 'ChangePPT-Body',
    mono: 'ChangePPT-Mono',
  };

  const fonts = {} as Record<FontVoice, EmbeddedFontPayload>;
  const shapers = {} as Record<FontVoice, HarfBuzzVoiceShaper>;
  const sfntBytes = {} as Record<FontVoice, number>;
  const voiceGlyphCounts = {} as Record<FontVoice, number>;
  const unionChars = new Set<string>();

  for (const voice of voices) {
    const resolved = resolveFontFile(voice, projectDir, {
      explicitPath: options?.explicit?.[voice],
      fontsDir: options?.fontsDir,
    });
    const targetText = perVoiceText[voice];
    for (const ch of targetText) unionChars.add(ch);
    voiceGlyphCounts[voice] = Array.from(targetText).length;

    const rawBuf = fs.readFileSync(resolved.filePath);

    // 1. Subset to SFNT (TTF/OTF) first
    const sfntRaw = await subsetFont(rawBuf, targetText, {
      targetFormat: 'sfnt',
    });
    const sfntBuf = Buffer.from(sfntRaw);
    sfntBytes[voice] = sfntBuf.byteLength;

    // 2. Inspect real glyph advances, kerning & font extents directly on the subsetted SFNT via HarfBuzz
    const shaper = createShaperFromSfnt(voice, new Uint8Array(sfntBuf));
    shapers[voice] = shaper;

    // 3. Compress that exact subsetted SFNT buffer to deterministic WOFF2
    const woff2Raw = await convertFont(sfntBuf, 'woff2');
    const woff2Buf = Buffer.from(woff2Raw);

    fonts[voice] = {
      family: families[voice],
      voice,
      mime: 'font/woff2',
      base64: woff2Buf.toString('base64'),
      byteLength: woff2Buf.byteLength,
      sourceName: resolved.sourceName,
      metrics: shaper.metrics,
    };
  }

  return {
    fonts,
    shapers,
    glyphCount: unionChars.size,
    voiceGlyphCounts,
    sfntBytes,
  };
}
