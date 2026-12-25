import type { ExtractedDeck } from './ast-extractor.js';
import type { FontMetrics, FontVoice, HarfBuzzVoiceShaper } from './fonts.js';

export const NO_LINE_START = new Set('，。！？；：、》」』】）…—·”’.,!?;:)]}%'.split(''));
export const NO_LINE_END = new Set('《「『【（([{¥$“‘\u00A0'.split(''));

/** Full-width CJK punctuation should NOT receive extra optical spacing next to Latin. */
const CJK_PUNCT = new Set('，。！？；：、》」』】）《「『【（…—·“”‘’'.split(''));

/** Optical spacing inserted between adjacent CJK ideographs and ASCII Latin/digits. */
export const CJK_LATIN_OPTICAL_GAP_EM = 0.14;

export interface PrecomputedLineSegment {
  text: string;
  xEm: number;
  widthEm: number;
  gapBeforeEm?: number;
}

export interface PrecomputedLineRun {
  text: string;
  widthEm: number;
  ascenderEm: number;
  descenderEm: number;
  segments?: PrecomputedLineSegment[];
}

export interface PrecomputedTextLayout {
  key: string;
  voice: FontVoice;
  sourceText: string;
  sizePx: number;
  maxWidthPx: number;
  ascenderEm: number;
  descenderEm: number;
  lineGapEm: number;
  unitsPerEm: number;
  kinsokuApplied: boolean;
  cjkLatinSpacing: boolean;
  lines: PrecomputedLineRun[];
}

export interface LayoutComputationResult {
  layouts: Record<string, PrecomputedTextLayout>;
  layoutNotes: {
    kinsokuApplied: boolean;
    cjkLatinSpacing: boolean;
    precomputedLines: Record<string, Record<string, string[]>>;
  };
}

export function isCjkIdeograph(ch: string): boolean {
  const cp = ch.codePointAt(0) ?? 0;
  return (
    (cp >= 0x4e00 && cp <= 0x9fff) ||
    (cp >= 0x3400 && cp <= 0x4dbf) ||
    (cp >= 0xf900 && cp <= 0xfaff) ||
    (cp >= 0x20000 && cp <= 0x2a6df)
  );
}

export function isCjkOrFullwidth(ch: string): boolean {
  if (isCjkIdeograph(ch)) return true;
  const cp = ch.codePointAt(0) ?? 0;
  return (
    (cp >= 0x3000 && cp <= 0x303f) ||
    (cp >= 0xff00 && cp <= 0xffef) ||
    ch === '…' ||
    ch === '—' ||
    ch === '·' ||
    ch === '“' ||
    ch === '”' ||
    ch === '‘' ||
    ch === '’'
  );
}

export function isAsciiAlnum(ch: string): boolean {
  const cp = ch.codePointAt(0) ?? 0;
  return (
    (cp >= 0x30 && cp <= 0x39) || // 0-9
    (cp >= 0x41 && cp <= 0x5a) || // A-Z
    (cp >= 0x61 && cp <= 0x7a)    // a-z
  );
}

export function needsOpticalSpacing(prev: string, next: string): boolean {
  if (!prev || !next) return false;
  if (prev === ' ' || next === ' ') return false;
  if (CJK_PUNCT.has(prev) || CJK_PUNCT.has(next)) return false;
  const prevCjk = isCjkIdeograph(prev);
  const nextCjk = isCjkIdeograph(next);
  const prevLat = isAsciiAlnum(prev);
  const nextLat = isAsciiAlnum(next);
  return (prevCjk && nextLat) || (prevLat && nextCjk);
}

function heuristicWidthEm(text: string): number {
  let w = 0;
  for (const ch of text) {
    if (isCjkOrFullwidth(ch)) w += 1.0;
    else if (ch === ' ') w += 0.28;
    else w += 0.56;
  }
  return w;
}

/**
 * Splits a single line into contiguous script runs with optical CJK-Latin spacing
 * metadata so Canvas2D keeps full Latin kerning/ligatures inside each run while
 * placing a crisp 0.14em gap at CJK <-> Latin/digit boundaries.
 */
export function buildOpticalSegments(
  line: string,
  measureEm: (s: string) => number = heuristicWidthEm,
): { segments: PrecomputedLineSegment[]; totalWidthEm: number } {
  if (!line) {
    return { segments: [], totalWidthEm: 0 };
  }
  const chars = Array.from(line);
  const rawParts: Array<{ text: string; gapBeforeEm: number }> = [];
  let buf = chars[0]!;
  let currentGap = 0;

  for (let i = 1; i < chars.length; i++) {
    const prev = chars[i - 1]!;
    const curr = chars[i]!;
    if (needsOpticalSpacing(prev, curr)) {
      rawParts.push({ text: buf, gapBeforeEm: currentGap });
      buf = curr;
      currentGap = CJK_LATIN_OPTICAL_GAP_EM;
    } else {
      buf += curr;
    }
  }
  rawParts.push({ text: buf, gapBeforeEm: currentGap });

  const segments: PrecomputedLineSegment[] = [];
  let cursorEm = 0;
  for (const part of rawParts) {
    if (part.gapBeforeEm > 0) cursorEm += part.gapBeforeEm;
    const widthEm = Math.round(measureEm(part.text) * 10000) / 10000;
    segments.push({
      text: part.text,
      xEm: Math.round(cursorEm * 10000) / 10000,
      widthEm,
      ...(part.gapBeforeEm > 0 ? { gapBeforeEm: part.gapBeforeEm } : {}),
    });
    cursorEm += widthEm;
  }

  return {
    segments,
    totalWidthEm: Math.round(cursorEm * 10000) / 10000,
  };
}

/**
 * Tokenizes a paragraph into UAX #14-aware atomic break units:
 * - CJK ideographs and punctuation are individual tokens (unless bound by kinsoku)
 * - Paired repeated symbols (……, ——) stay together
 * - Contiguous Latin words / numbers (including internal `,`, `.`, `:`, `-`, `+`, `%`, `^`, `'`) stay atomic
 * - Whitespace stays separate so trailing spaces can be trimmed cleanly on line wraps
 */
export function tokenizeUAX14(para: string): string[] {
  const chars = Array.from(para);
  const tokens: string[] = [];
  let i = 0;

  while (i < chars.length) {
    const ch = chars[i]!;

    // Whitespace run
    if (ch === ' ' || ch === '\t') {
      let ws = ch;
      i += 1;
      while (i < chars.length && (chars[i] === ' ' || chars[i] === '\t')) {
        ws += chars[i]!;
        i += 1;
      }
      tokens.push(ws);
      continue;
    }

    // Keep paired ellipsis / em-dash atomic
    if ((ch === '…' || ch === '—') && i + 1 < chars.length && chars[i + 1] === ch) {
      let pair = ch;
      i += 1;
      while (i < chars.length && chars[i] === ch) {
        pair += chars[i]!;
        i += 1;
      }
      tokens.push(pair);
      continue;
    }

    // CJK or opening/closing punctuation (handle NBSP in gluing pass below)
    if (ch === '\u00A0') {
      tokens.push(ch);
      i += 1;
      continue;
    }

    if (isCjkOrFullwidth(ch) || NO_LINE_START.has(ch) || NO_LINE_END.has(ch)) {
      tokens.push(ch);
      i += 1;
      continue;
    }

    // Atomic ASCII / Latin word or numeric sequence (e.g. "48,000", "3.14%", "ChangePPT", "v1.0")
    let word = ch;
    i += 1;
    while (i < chars.length) {
      const next = chars[i]!;
      const after = chars[i + 1];
      if (next === ' ' || next === '\t' || next === '\u00A0' || isCjkOrFullwidth(next) || NO_LINE_END.has(next)) {
        break;
      }
      if (NO_LINE_START.has(next)) {
        // Keep internal numeric/word punctuation (e.g. 48,000 or 3.14 or a-b) attached
        if ((next === ',' || next === '.' || next === ':' || next === '/') && after && isAsciiAlnum(after)) {
          word += next;
          i += 1;
          continue;
        }
        break;
      }
      word += next;
      i += 1;
    }
    tokens.push(word);
  }

  // Glue NBSP (\u00A0) tightly to adjacent tokens so it never strips or breaks across lines
  const bound: string[] = [];
  for (let k = 0; k < tokens.length; k++) {
    const tok = tokens[k]!;
    if (tok === '\u00A0') {
      const next = tokens[k + 1];
      if (bound.length > 0 && next !== undefined) {
        bound[bound.length - 1] = bound[bound.length - 1]! + tok + next;
        k += 1;
      } else if (bound.length > 0) {
        bound[bound.length - 1] = bound[bound.length - 1]! + tok;
      } else if (next !== undefined) {
        bound.push(tok + next);
        k += 1;
      } else {
        bound.push(tok);
      }
    } else {
      bound.push(tok);
    }
  }
  return bound;
}

/**
 * Checks whether a break is legal between `prevLastChar` and `nextFirstChar`
 * under strict zh-CN kinsoku (行首禁则 / 行尾禁则).
 */
function canBreakBetween(prevLastChar: string, nextFirstChar: string): boolean {
  if (!prevLastChar || !nextFirstChar) return true;
  if (NO_LINE_START.has(nextFirstChar)) return false;
  if (NO_LINE_END.has(prevLastChar)) return false;
  return true;
}

export interface LineBreakOptions {
  /** Maximum line width in em units. */
  maxWidthEm: number;
  /** Real font width measurer (HarfBuzz on subsetted SFNT). */
  measureWidthEm?: (s: string) => number;
  /** Apply optical CJK-Latin spacing when checking line widths. */
  cjkLatinSpacing?: boolean;
}

/**
 * Computes deterministic build-time line breaks with UAX #14 basics,
 * strict zh-CN kinsoku (行首禁则 / 行尾禁则), and optical CJK-Latin spacing.
 */
export function breakLinesKinsokuEm(text: string, opts: LineBreakOptions): string[] {
  if (!text) return [''];
  const measure = opts.measureWidthEm ?? heuristicWidthEm;
  const maxEm = Number.isFinite(opts.maxWidthEm) && opts.maxWidthEm > 0 ? opts.maxWidthEm : Infinity;
  const measureLine = (s: string): number => {
    if (!opts.cjkLatinSpacing) return measure(s);
    return buildOpticalSegments(s, measure).totalWidthEm;
  };

  const paragraphs = text.split('\n');
  const out: string[] = [];

  for (const para of paragraphs) {
    if (para.length === 0) {
      out.push('');
      continue;
    }
    const tokens = tokenizeUAX14(para);
    let currentTokens: string[] = [];

    const flush = (toks: string[]) => {
      const joined = toks.join('').replace(/[ \t]+$/g, '');
      out.push(joined);
    };

    const isAsciiBreakWhitespace = (s: string) => /^[ \t]+$/.test(s);

    for (let ti = 0; ti < tokens.length; ti++) {
      const tok = tokens[ti]!;
      if (currentTokens.length === 0) {
        if (isAsciiBreakWhitespace(tok)) continue; // skip leading ASCII whitespace on wrapped line (preserve NBSP)
        currentTokens.push(tok);
        continue;
      }

      const candidate = [...currentTokens, tok].join('').replace(/[ \t]+$/g, '');
      if (measureLine(candidate) <= maxEm) {
        currentTokens.push(tok);
        continue;
      }

      // Line would overflow: ignore pure ASCII whitespace at break boundary (preserve NBSP)
      if (isAsciiBreakWhitespace(tok)) {
        flush(currentTokens);
        currentTokens = [];
        continue;
      }

      const prevJoined = currentTokens.join('').replace(/[ \t]+$/g, '');
      const prevChars = Array.from(prevJoined);
      const prevLast = prevChars[prevChars.length - 1] ?? '';
      const tokFirst = Array.from(tok)[0] ?? '';

      // Case 1: Strict kinsoku check — cannot break before NO_LINE_START or after NO_LINE_END
      if (!canBreakBetween(prevLast, tokFirst)) {
        // Walk backwards inside currentTokens to find the rightmost legal break point
        let splitAt = -1;
        for (let k = currentTokens.length - 1; k >= 1; k--) {
          const leftStr = currentTokens.slice(0, k).join('').replace(/[ \t]+$/g, '');
          const rightTok = currentTokens[k]!;
          const leftLast = Array.from(leftStr).pop() ?? '';
          const rightFirst = Array.from(rightTok)[0] ?? '';
          if (isAsciiBreakWhitespace(rightTok)) {
            if (canBreakBetween(leftLast, Array.from(currentTokens[k + 1] ?? tok)[0] ?? '')) {
              splitAt = k;
              break;
            }
            continue;
          }
          if (canBreakBetween(leftLast, rightFirst)) {
            splitAt = k;
            break;
          }
        }

        if (splitAt > 0) {
          const leftPart = currentTokens.slice(0, splitAt);
          const carry = currentTokens.slice(splitAt).filter((t, idx) => idx > 0 || !isAsciiBreakWhitespace(t));
          flush(leftPart);
          currentTokens = [...carry, tok];
          continue;
        }

        // Narrow-width edge case: keep opening bracket + following char or chained closing brackets together
        if (NO_LINE_END.has(prevLast)) {
          currentTokens.push(tok);
          continue;
        }
        if (NO_LINE_START.has(tokFirst)) {
          // Hang consecutive closing punctuation (`中））`) onto the current line
          currentTokens.push(tok);
          const nextTok = tokens[ti + 1];
          if (nextTok && NO_LINE_START.has(Array.from(nextTok)[0] ?? '')) {
            continue;
          }
          flush(currentTokens);
          currentTokens = [];
          continue;
        }
      }

      // Standard legal wrap
      flush(currentTokens);
      currentTokens = [tok];
    }

    if (currentTokens.length > 0) {
      flush(currentTokens);
    }
  }

  return out.length > 0 ? out : [''];
}

/**
 * Convenience wrapper for character-budget line breaking (used by standalone tests/notes).
 */
export function breakLineKinsoku(text: string, maxCharsPerLine = 28): string[] {
  return breakLinesKinsokuEm(text, {
    maxWidthEm: maxCharsPerLine,
    measureWidthEm: heuristicWidthEm,
    cjkLatinSpacing: true,
  });
}

const DEFAULT_FALLBACK_METRICS: FontMetrics = {
  unitsPerEm: 1000,
  ascender: 880,
  descender: -120,
  lineGap: 0,
  ascenderEm: 0.88,
  descenderEm: -0.12,
  lineGapEm: 0,
};

export function computeDeckLayouts(
  deck: ExtractedDeck,
  shapers: Record<FontVoice, HarfBuzzVoiceShaper>,
): LayoutComputationResult {
  const layouts: Record<string, PrecomputedTextLayout> = {};
  const precomputedLines: Record<string, Record<string, string[]>> = {};

  const buildLayoutEntry = (
    key: string,
    voice: FontVoice,
    sourceText: string,
    sizePx: number,
    maxWidthPx: number,
  ): PrecomputedTextLayout => {
    const shaper = shapers[voice];
    const bodyShaper = shapers.body;
    const metrics = shaper?.metrics ?? DEFAULT_FALLBACK_METRICS;
    const measureEm = (s: string): number => {
      if (!shaper) return heuristicWidthEm(s);
      if (voice !== 'mono' || !bodyShaper) return shaper.measureWidthEm(s);
      // Split mono voice into ASCII spans (mono shaper) and non-ASCII/CJK spans (body fallback shaper)
      // matching runtime CSS `"ChangePPT-Mono", "ChangePPT-Body"` fallback metrics accurately!
      let total = 0;
      let buf = '';
      let bufIsAscii: boolean | null = null;
      const flushSpan = () => {
        if (!buf) return;
        total += bufIsAscii ? shaper.measureWidthEm(buf) : bodyShaper.measureWidthEm(buf);
        buf = '';
      };
      for (const ch of s) {
        const isAscii = (ch.codePointAt(0) ?? 0) <= 0x7f;
        if (bufIsAscii === null || bufIsAscii === isAscii) {
          bufIsAscii = isAscii;
          buf += ch;
        } else {
          flushSpan();
          bufIsAscii = isAscii;
          buf = ch;
        }
      }
      flushSpan();
      return total;
    };
    const maxWidthEm = maxWidthPx / Math.max(1, sizePx);

    const wrapped = breakLinesKinsokuEm(sourceText, {
      maxWidthEm,
      measureWidthEm: measureEm,
      cjkLatinSpacing: true,
    });

    const lines: PrecomputedLineRun[] = wrapped.map((lineText) => {
      const opt = buildOpticalSegments(lineText, measureEm);
      const hasMultiple = opt.segments.length > 1;
      const widthEm = hasMultiple
        ? opt.totalWidthEm
        : Math.round(measureEm(lineText) * 10000) / 10000;
      return {
        text: lineText,
        widthEm,
        ascenderEm: metrics.ascenderEm,
        descenderEm: metrics.descenderEm,
        ...(hasMultiple ? { segments: opt.segments } : {}),
      };
    });

    return {
      key,
      voice,
      sourceText,
      sizePx,
      maxWidthPx,
      ascenderEm: metrics.ascenderEm,
      descenderEm: metrics.descenderEm,
      lineGapEm: metrics.lineGapEm,
      unitsPerEm: metrics.unitsPerEm,
      kinsokuApplied: true,
      cjkLatinSpacing: true,
      lines,
    };
  };

  for (const scene of deck.scenes) {
    for (const [textKey, spec] of Object.entries(scene.text)) {
      const maxWidthPx = spec.style.maxWidth ?? 1800; // DESIGN_WIDTH - 120 default
      if (spec.kind === 'copy') {
        const entries: Array<[string, string]> = [];
        if (spec.value.zh !== undefined) entries.push(['zh', spec.value.zh]);
        if (spec.value.en !== undefined && spec.value.en !== spec.value.zh) {
          entries.push(['en', spec.value.en]);
        }
        if (entries.length === 0 && spec.value.all[0] !== undefined) {
          entries.push(['default', spec.value.all[0]]);
        }
        for (const [loc, txt] of entries) {
          const id = `${scene.id}:${textKey}:${loc}`;
          const layout = buildLayoutEntry(id, spec.style.voice, txt, spec.style.size, maxWidthPx);
          layouts[id] = layout;
          precomputedLines[id] = { [loc]: layout.lines.map((l) => l.text) };
        }
      } else if (spec.kind === 'variants') {
        for (const [varKey, lv] of Object.entries(spec.values)) {
          const entries: Array<[string, string]> = [];
          if (lv.zh !== undefined) entries.push(['zh', lv.zh]);
          if (lv.en !== undefined && lv.en !== lv.zh) entries.push(['en', lv.en]);
          if (entries.length === 0 && lv.all[0] !== undefined) {
            entries.push(['default', lv.all[0]]);
          }
          for (const [loc, txt] of entries) {
            const id = `${scene.id}:${textKey}:${varKey}:${loc}`;
            const layout = buildLayoutEntry(id, spec.style.voice, txt, spec.style.size, maxWidthPx);
            layouts[id] = layout;
            precomputedLines[id] = { [loc]: layout.lines.map((l) => l.text) };
          }
        }
      }
    }
  }

  // Sort keys deterministically for byte-identical JSON output
  const sortedLayouts: Record<string, PrecomputedTextLayout> = {};
  for (const k of Object.keys(layouts).sort()) {
    sortedLayouts[k] = layouts[k]!;
  }
  const sortedNotes: Record<string, Record<string, string[]>> = {};
  for (const k of Object.keys(precomputedLines).sort()) {
    sortedNotes[k] = precomputedLines[k]!;
  }

  return {
    layouts: sortedLayouts,
    layoutNotes: {
      kinsokuApplied: true,
      cjkLatinSpacing: true,
      precomputedLines: sortedNotes,
    },
  };
}

/**
 * Legacy helper retained for backward compatibility.
 */
export function computeLayoutNotes(entries: Record<string, string>): {
  kinsokuApplied: boolean;
  cjkLatinSpacing: boolean;
  precomputedLines: Record<string, Record<string, string[]>>;
} {
  const precomputedLines: Record<string, Record<string, string[]>> = {};
  for (const k of Object.keys(entries).sort()) {
    const text = entries[k]!;
    precomputedLines[k] = {
      default: breakLineKinsoku(text, 24),
    };
  }
  return {
    kinsokuApplied: true,
    cjkLatinSpacing: true,
    precomputedLines,
  };
}
