import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';
import {
  extractDeckAST,
  formatDiagnostic,
  type CompilerDiagnostic,
} from './ast-extractor.js';
import { subsetDeckFonts, type FontVoice } from './fonts.js';
import { computeDeckLayouts } from './layout.js';

export const TARGET_HTML_BYTES = Math.floor(2.2 * 1024 * 1024); // 2,306,867 B (2.2 MiB)
export const HARD_CEILING_BYTES = 5_000_000; // 5,000,000 B

export interface SizeBudgetBreakdown {
  jsRuntimeAndScenesBytes: number;
  layoutManifestBytes: number;
  fontRawBytes: Record<FontVoice | 'total', number>;
  fontBase64Bytes: Record<FontVoice | 'total', number>;
  htmlCssCspBytes: number;
  totalBytes: number;
  targetBytes: number;
  hardCeilingBytes: number;
  overTarget: boolean;
  overCeiling: boolean;
}

export interface BuildDeckOptions {
  deckPath: string;
  outPath: string;
  fontsDir?: string;
  explicitFonts?: Partial<Record<FontVoice, string>>;
  /** When true, injects SSE live-reload client (used exclusively by `changeppt dev`). */
  devLiveReload?: boolean;
  /** When true, skips throwing on hard ceiling exceeded (still reports `overCeiling: true`). */
  allowOverCeiling?: boolean;
}

export interface BuildDeckResult {
  outPath: string;
  html: string;
  htmlBytes: number;
  jsBytes: number;
  sha256: string;
  fontBytes: Record<FontVoice, number>;
  sfntBytes: Record<FontVoice, number>;
  fontSources: Record<FontVoice, string>;
  glyphCount: number;
  voiceGlyphCounts: Record<FontVoice, number>;
  layoutCount: number;
  scriptHash: string;
  styleHash: string;
  buildTimeMs: number;
  budget: SizeBudgetBreakdown;
  watchedFiles: string[];
  diagnostics: CompilerDiagnostic[];
}

export class DeckCompileError extends Error {
  constructor(
    public readonly diagnostics: CompilerDiagnostic[],
    message?: string,
  ) {
    super(
      message ??
        diagnostics
          .filter((d) => d.severity === 'error')
          .map((d) => formatDiagnostic(d))
          .join('\n'),
    );
    this.name = 'DeckCompileError';
  }
}

export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(',')}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  const pairs: string[] = [];
  for (const k of keys) {
    const v = obj[k];
    if (v === undefined) continue;
    pairs.push(`${JSON.stringify(k)}:${stableStringify(v)}`);
  }
  return `{${pairs.join(',')}}`;
}

const HUD_CSS = `
:root {
  color-scheme: dark;
  --cppt-font-ui: "ChangePPT-Mono", "ChangePPT-Body", "Segoe UI", monospace;
}
*, *::before, *::after {
  box-sizing: border-box;
}
html, body {
  margin: 0;
  padding: 0;
  width: 100%;
  height: 100%;
  overflow: hidden;
  background: #06080d;
  font-family: var(--cppt-font-ui);
  user-select: none;
  -webkit-font-smoothing: antialiased;
}
body.idle {
  cursor: none;
}
#stage {
  position: fixed;
  inset: 0;
  width: 100vw;
  height: 100vh;
  display: block;
  touch-action: none;
}
#ui {
  position: fixed;
  inset: 0;
  pointer-events: none;
  z-index: 20;
}
#ui.is-headless .cppt-hud-bar,
#ui.is-headless .cppt-progress-track {
  opacity: 0;
  pointer-events: none;
}
.cppt-progress-track {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  height: 2px;
  background: rgba(255, 255, 255, 0.08);
  z-index: 30;
}
.cppt-progress-fill {
  height: 100%;
  width: 0%;
  background: linear-gradient(90deg, #74a6ff, #c2d9ff);
  transition: width 160ms ease-out;
}
.cppt-hud-bar {
  position: fixed;
  right: 20px;
  bottom: 16px;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 10px;
  border-radius: 999px;
  background: rgba(10, 14, 22, 0.56);
  border: 1px solid rgba(255, 255, 255, 0.12);
  backdrop-filter: blur(12px);
  color: rgba(235, 242, 255, 0.88);
  font-size: 11px;
  letter-spacing: 0.06em;
  pointer-events: auto;
  transition: opacity 220ms ease;
}
.cppt-hud-bar.is-light {
  background: rgba(246, 248, 252, 0.72);
  border-color: rgba(18, 24, 38, 0.14);
  color: rgba(18, 24, 38, 0.86);
}
body.idle .cppt-hud-bar {
  opacity: 0.14;
}
.cppt-hud-page {
  padding: 0 4px;
  font-variant-numeric: tabular-nums;
}
.cppt-hud-sep {
  opacity: 0.4;
}
.cppt-hud-btn {
  appearance: none;
  border: 1px solid transparent;
  background: transparent;
  color: inherit;
  font: inherit;
  font-size: 10px;
  padding: 3px 7px;
  border-radius: 999px;
  cursor: pointer;
  transition: background 140ms ease, border-color 140ms ease;
}
.cppt-hud-btn:hover {
  background: rgba(255, 255, 255, 0.12);
  border-color: rgba(255, 255, 255, 0.22);
}
.cppt-hud-btn.is-active {
  background: rgba(116, 166, 255, 0.26);
  border-color: rgba(116, 166, 255, 0.65);
  color: #dbe8ff;
}
.cppt-drawer {
  position: fixed;
  left: 24px;
  right: 24px;
  bottom: 58px;
  max-width: 820px;
  margin: 0 auto;
  padding: 16px 20px;
  border-radius: 14px;
  background: rgba(9, 13, 21, 0.86);
  border: 1px solid rgba(158, 197, 255, 0.24);
  backdrop-filter: blur(18px);
  color: #e8eefb;
  pointer-events: auto;
  opacity: 0;
  transform: translateY(14px);
  visibility: hidden;
  transition: opacity 200ms ease, transform 200ms ease, visibility 200ms;
  z-index: 40;
}
.cppt-drawer.is-open {
  opacity: 1;
  transform: translateY(0);
  visibility: visible;
}
.cppt-drawer-header {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 10px;
  font-size: 11px;
  letter-spacing: 0.1em;
  color: #8fb4ff;
}
.cppt-drawer-meta {
  flex: 1;
  color: rgba(210, 224, 248, 0.65);
  letter-spacing: 0.04em;
}
.cppt-drawer-close {
  border: none;
  background: transparent;
  color: rgba(255, 255, 255, 0.72);
  font-size: 18px;
  cursor: pointer;
  padding: 0 4px;
}
.cppt-drawer-body {
  font-family: "ChangePPT-Body", "ChangePPT-Display", "Segoe UI", sans-serif;
  font-size: 15px;
  line-height: 1.6;
  white-space: pre-wrap;
  color: #eef3ff;
}
.cppt-toast {
  position: fixed;
  top: 22px;
  left: 50%;
  transform: translate(-50%, -12px);
  padding: 9px 16px;
  border-radius: 999px;
  background: rgba(15, 21, 34, 0.9);
  border: 1px solid rgba(158, 197, 255, 0.35);
  color: #eaf2ff;
  font-size: 12px;
  opacity: 0;
  visibility: hidden;
  transition: opacity 180ms ease, transform 180ms ease, visibility 180ms;
  z-index: 60;
}
.cppt-toast.is-visible {
  opacity: 1;
  transform: translate(-50%, 0);
  visibility: visible;
}
.cppt-modal {
  position: fixed;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(4, 6, 10, 0.72);
  backdrop-filter: blur(10px);
  opacity: 0;
  visibility: hidden;
  pointer-events: none;
  transition: opacity 180ms ease, visibility 180ms;
  z-index: 50;
}
.cppt-modal.is-open {
  opacity: 1;
  visibility: visible;
  pointer-events: auto;
}
.cppt-modal-card {
  width: min(560px, 90vw);
  padding: 24px 28px;
  border-radius: 16px;
  background: rgba(12, 16, 26, 0.92);
  border: 1px solid rgba(255, 255, 255, 0.14);
  color: #eaf0fc;
}
.cppt-overview-card {
  width: min(1040px, 94vw);
  max-height: 86vh;
  overflow-y: auto;
}
.cppt-modal-title {
  margin: 0 0 18px;
  font-size: 13px;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: #9ec5ff;
}
.cppt-shortcut-grid {
  display: grid;
  grid-template-columns: max-content 1fr;
  gap: 10px 22px;
  font-size: 12px;
}
.cppt-kbd {
  color: #cfe0ff;
  font-weight: 600;
}
.cppt-kbd-desc {
  color: rgba(226, 234, 248, 0.75);
}
.cppt-overview-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(210px, 1fr));
  gap: 12px;
}
.cppt-overview-tile {
  text-align: left;
  padding: 10px 10px 12px;
  border-radius: 12px;
  background: rgba(255, 255, 255, 0.04);
  border: 1px solid rgba(255, 255, 255, 0.12);
  color: #eaf0fc;
  cursor: pointer;
  transition: border-color 140ms ease, background 140ms ease, transform 140ms ease;
}
.cppt-overview-tile:hover {
  border-color: rgba(142, 185, 255, 0.55);
  background: rgba(116, 166, 255, 0.09);
  transform: translateY(-2px);
}
.cppt-overview-tile.is-current {
  border-color: #8eb9ff;
  background: rgba(116, 166, 255, 0.16);
}
.cppt-overview-thumb {
  width: 100%;
  aspect-ratio: 16 / 9;
  border-radius: 8px;
  overflow: hidden;
  background: rgba(6, 10, 18, 0.85);
  border: 1px solid rgba(255, 255, 255, 0.08);
  margin-bottom: 8px;
}
.cppt-overview-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
  opacity: 0;
  transition: opacity 180ms ease;
}
.cppt-overview-img.is-ready {
  opacity: 1;
}
.cppt-overview-meta {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 4px;
}
.cppt-overview-num {
  font-size: 11px;
  color: #8fb4ff;
  font-variant-numeric: tabular-nums;
}
.cppt-overview-tr {
  font-size: 9px;
  letter-spacing: 0.04em;
  padding: 2px 6px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.07);
  color: rgba(210, 224, 248, 0.72);
}
.cppt-overview-title {
  font-family: "ChangePPT-Body", "ChangePPT-Display", "Segoe UI", sans-serif;
  font-size: 14px;
  font-weight: 600;
  margin-bottom: 2px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.cppt-overview-id {
  font-size: 10px;
  color: rgba(220, 230, 245, 0.52);
}
`.trim();

const DEV_RELOAD_CLIENT_JS = `(() => {
  const es = new EventSource('/events');
  let overlay = null;
  const hideOverlay = () => { if (overlay) { overlay.remove(); overlay = null; } };
  const showOverlay = (lines) => {
    hideOverlay();
    overlay = document.createElement('pre');
    overlay.style.cssText = 'position:fixed;inset:24px;z-index:99999;margin:0;padding:24px;overflow:auto;border-radius:14px;background:rgba(20,8,12,0.95);border:1px solid rgba(255,107,129,0.55);color:#ffd6dc;font:13px/1.6 Consolas,monospace;white-space:pre-wrap;pointer-events:auto;';
    overlay.textContent = '[ChangePPT Dev Error]\\n\\n' + lines;
    document.body.appendChild(overlay);
  };
  es.onmessage = (ev) => {
    try {
      const msg = JSON.parse(ev.data);
      if (msg.type === 'reload') { hideOverlay(); window.location.reload(); }
      else if (msg.type === 'error') { showOverlay(msg.message || 'Build failed'); }
    } catch {}
  };
})();`;

function sha256Base64(content: string): string {
  return crypto.createHash('sha256').update(content, 'utf8').digest('base64');
}

function sha256Hex(content: string): string {
  return crypto.createHash('sha256').update(content, 'utf8').digest('hex');
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function renderDevErrorOverlayHtml(title: string, message: string): string {
  const css = 'body{margin:0;min-height:100vh;background:#0d090c;color:#ffd8df;font:14px/1.65 Consolas,"Segoe UI",monospace;padding:36px;}pre{background:rgba(255,77,109,0.08);border:1px solid rgba(255,107,129,0.45);border-radius:12px;padding:20px;white-space:pre-wrap;overflow:auto;}h1{font-size:16px;color:#ff8ea1;margin:0 0 14px;}';
  const styleHash = sha256Base64(css);
  const scriptHash = sha256Base64(DEV_RELOAD_CLIENT_JS);
  const csp = [
    "default-src 'none'",
    `script-src 'sha256-${scriptHash}'`,
    `style-src 'sha256-${styleHash}'`,
    "connect-src 'self'",
    "base-uri 'none'",
  ].join('; ');
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta http-equiv="Content-Security-Policy" content="${csp}" />
<title>${escapeHtml(title)}</title>
<style>${css}</style>
</head>
<body>
<h1>[ChangePPT Dev] Compile Error</h1>
<pre>${escapeHtml(message)}</pre>
<script>${DEV_RELOAD_CLIENT_JS}</script>
</body>
</html>
`;
}

const TRANSITION_EXPORTS: Record<string, string> = {
  fade: 'fadeTransition',
  'portal-in': 'portalInTransition',
  'portal-out': 'portalOutTransition',
  fold: 'foldTransition',
  wash: 'washTransition',
  flaps: 'flapsTransition',
  slam: 'slamTransition',
  daybreak: 'daybreakTransition',
  line: 'lineTransition',
  tear: 'tearTransition',
  'depth-dissolve': 'depthDissolveTransition',
};

const PRIMITIVE_FILES = [
  'choreography',
  'corporate-takeover',
  'split-comparator',
  'exponential-tower',
  'domino-cascade',
  'swarm-field',
  'morph-calendar',
  'lantern-field',
  'divergence-rig',
];

const LOOKDEV_FILES = [
  'environment',
  'materials',
  'geometry',
  'ground',
  'sky',
];

export function resolveCorePaths(): {
  coreSrcDir: string;
  coreEntry: string;
  aliases: Record<string, string>;
  workspaceNodeModules: string[];
} {
  const cliDir = path.dirname(fileURLToPath(import.meta.url));
  const coreSrcDir = path.resolve(cliDir, '../../../core/src');
  const rootNodeModules = path.resolve(cliDir, '../../../../node_modules');
  const cliNodeModules = path.resolve(cliDir, '../../node_modules');
  const coreNodeModules = path.resolve(cliDir, '../../../core/node_modules');
  const nodePaths = [coreNodeModules, cliNodeModules, rootNodeModules].filter((p) => fs.existsSync(p));
  const aliases: Record<string, string> = {
    '@changeppt/core': path.join(coreSrcDir, 'index.ts'),
  };
  for (const name of Object.keys(TRANSITION_EXPORTS)) {
    aliases[`@changeppt/core/transitions/${name}`] = path.join(coreSrcDir, 'transitions', `${name}.ts`);
  }
  aliases['@changeppt/core/transitions'] = path.join(coreSrcDir, 'transitions', 'index.ts');
  for (const name of PRIMITIVE_FILES) {
    aliases[`@changeppt/core/primitives/${name}`] = path.join(coreSrcDir, 'primitives', `${name}.ts`);
  }
  aliases['@changeppt/core/primitives'] = path.join(coreSrcDir, 'primitives', 'index.ts');
  for (const name of LOOKDEV_FILES) {
    aliases[`@changeppt/core/lookdev/${name}`] = path.join(coreSrcDir, 'lookdev', `${name}.ts`);
  }
  aliases['@changeppt/core/lookdev'] = path.join(coreSrcDir, 'lookdev', 'index.ts');
  return {
    coreSrcDir,
    coreEntry: path.join(coreSrcDir, 'index.ts'),
    aliases,
    workspaceNodeModules: nodePaths,
  };
}

export async function compileDeckBundle(
  opts: Omit<BuildDeckOptions, 'outPath'> & { outPath?: string },
): Promise<BuildDeckResult> {
  const t0 = performance.now();
  const absDeckPath = path.resolve(opts.deckPath);
  if (!fs.existsSync(absDeckPath)) {
    throw new Error(`Deck entry not found: ${absDeckPath}`);
  }
  const projectDir = path.dirname(absDeckPath);
  const absOutPath = opts.outPath
    ? path.resolve(opts.outPath)
    : path.join(projectDir, 'dist', 'index.html');

  // 1. Static TS AST extraction & validation (NEVER executes browser scene code in Node!)
  const astResult = extractDeckAST(absDeckPath);
  if (astResult.hasErrors || !astResult.deck) {
    throw new DeckCompileError(astResult.diagnostics);
  }
  const extractedDeck = astResult.deck;
  const deckTitle =
    extractedDeck.title[extractedDeck.defaultLocale] ??
    extractedDeck.title.zh ??
    extractedDeck.title.en ??
    extractedDeck.title.plain ??
    'ChangePPT Deck';

  // Merge explicit font paths: CLI override > deck.fonts
  const mergedExplicitFonts: Partial<Record<FontVoice, string>> = {
    ...extractedDeck.fonts,
    ...(opts.explicitFonts ?? {}),
  };

  // 2. Per-voice closed glyph subsetting -> HarfBuzz SFNT metrics -> deterministic WOFF2
  const subset = await subsetDeckFonts(projectDir, astResult.voiceGlyphs, {
    fontsDir: opts.fontsDir,
    explicit: mergedExplicitFonts,
  });

  // 3. Real HarfBuzz metric-driven line layout with UAX #14 + strict zh-CN kinsoku + CJK-Latin spacing
  const layoutResult = computeDeckLayouts(extractedDeck, subset.shapers);

  // Build deterministic manifest JSON (zero timestamps, zero random IDs, zero OS paths)
  const manifestObj = {
    fonts: {
      body: subset.fonts.body,
      display: subset.fonts.display,
      mono: subset.fonts.mono,
    },
    glyphCount: subset.glyphCount,
    layoutNotes: layoutResult.layoutNotes,
    layouts: layoutResult.layouts,
    voiceGlyphCounts: subset.voiceGlyphCounts,
  };
  const manifestJson = stableStringify(manifestObj);

  // Manifest JSON size excluding base64 font blobs
  const manifestWithoutBase64 = stableStringify({
    ...manifestObj,
    fonts: {
      body: { ...subset.fonts.body, base64: '' },
      display: { ...subset.fonts.display, base64: '' },
      mono: { ...subset.fonts.mono, base64: '' },
    },
  });
  const layoutManifestBytes = Buffer.byteLength(manifestWithoutBase64, 'utf8');

  const corePaths = resolveCorePaths();
  // Use relative deck specifier from resolveDir so builds never embed OS absolute paths
  const relDeckImport = `./${path.relative(projectDir, absDeckPath).replace(/\\/g, '/')}`;

  // Tree-shakeable transition auto-registration: import ONLY the built-in transitions used by this deck
  const usedBuiltins = new Set<string>();
  for (const sc of extractedDeck.scenes) {
    const trId = sc.exit?.transition;
    if (trId && Object.prototype.hasOwnProperty.call(TRANSITION_EXPORTS, trId)) {
      usedBuiltins.add(trId);
    }
  }
  const sortedBuiltins = Array.from(usedBuiltins).sort();
  const trImports = sortedBuiltins
    .map((id) => `import { ${TRANSITION_EXPORTS[id]!} } from "@changeppt/core/transitions/${id}";`)
    .join('\n');
  const trEntries = sortedBuiltins
    .map((id) => `    ${JSON.stringify(id)}: ${TRANSITION_EXPORTS[id]!},`)
    .join('\n');

  // Build compact deterministic source map (relative forward-slash paths — zero OS absolute path leakage!)
  const toRelLoc = (file: string, line: number, col: number): string => {
    const rel = path.relative(projectDir, file).replace(/\\/g, '/');
    return `${rel || path.basename(file)}:${line}:${col}`;
  };
  const sourceMapScenes: Record<string, { scene: string; exit?: string; beats: Record<string, string>; text: Record<string, string> }> = {};
  for (const sc of extractedDeck.scenes) {
    const beatsMap: Record<string, string> = {};
    for (const b of sc.beats) {
      beatsMap[b.id] = toRelLoc(b.file, b.line, b.col);
    }
    const textMap: Record<string, string> = {};
    for (const [tk, tsSpec] of Object.entries(sc.text)) {
      textMap[tk] = toRelLoc(tsSpec.file, tsSpec.line, tsSpec.col);
    }
    const entry: { scene: string; exit?: string; beats: Record<string, string>; text: Record<string, string> } = {
      scene: toRelLoc(sc.file, sc.line, sc.col),
      beats: beatsMap,
      text: textMap,
    };
    if (sc.exit) {
      entry.exit = toRelLoc(sc.exit.file, sc.exit.line, sc.exit.col);
    }
    sourceMapScenes[sc.id] = entry;
  }
  const sourceMapObj = {
    deck: path.basename(absDeckPath),
    scenes: sourceMapScenes,
  };
  const sourceMapJson = stableStringify(sourceMapObj);

  const virtualEntry = `
import { mountDeck } from "@changeppt/core";
${trImports}
import deck from ${JSON.stringify(relDeckImport)};

window.__CHANGEPPT_FONT_MANIFEST__ = ${manifestJson};
window.__CHANGEPPT_SOURCE_MAP__ = ${sourceMapJson};
mountDeck({
  deck,
  transitions: {
${trEntries}
    ...(deck.transitions ?? {}),
  },
});
`;

  // 4. Deterministic minified IIFE bundle via esbuild
  const bundled = await esbuild.build({
    stdin: {
      contents: virtualEntry,
      resolveDir: projectDir,
      loader: 'ts',
      sourcefile: '__changeppt_entry.ts',
    },
    bundle: true,
    format: 'iife',
    platform: 'browser',
    target: ['es2022'],
    charset: 'utf8',
    minify: true,
    treeShaking: true,
    legalComments: 'none',
    write: false,
    logLevel: 'silent',
    nodePaths: corePaths.workspaceNodeModules,
    alias: corePaths.aliases,
  });

  const outFile = bundled.outputFiles?.[0];
  if (!outFile) {
    throw new Error('esbuild produced no output bundle.');
  }

  // Also measure JS runtime + scenes cleanly without manifest JSON
  const rawJsCode = outFile.text.replace(/<\/script/gi, '<\\/script');
  const devScriptTag = opts.devLiveReload ? `<script>${DEV_RELOAD_CLIENT_JS}</script>` : '';

  // 5. Strict SHA-256 CSP header
  const styleHash = sha256Base64(HUD_CSS);
  const scriptHash = sha256Base64(rawJsCode);
  const scriptSrcParts = [`'sha256-${scriptHash}'`];
  if (opts.devLiveReload) {
    scriptSrcParts.push(`'sha256-${sha256Base64(DEV_RELOAD_CLIENT_JS)}'`);
  }
  const csp = [
    "default-src 'none'",
    `script-src ${scriptSrcParts.join(' ')}`,
    `style-src 'sha256-${styleHash}'`,
    "img-src data: blob:",
    "font-src data: blob:",
    "media-src data: blob:",
    opts.devLiveReload ? "connect-src 'self'" : "connect-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ');

  const html = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<meta http-equiv="Content-Security-Policy" content="${csp}" />
<title>${escapeHtml(deckTitle)}</title>
<style>${HUD_CSS}</style>
</head>
<body>
<canvas id="stage"></canvas>
<div id="ui"></div>
<script>${rawJsCode}</script>${devScriptTag ? `\n${devScriptTag}` : ''}
</body>
</html>
`;

  const htmlBytes = Buffer.byteLength(html, 'utf8');
  const jsBytes = Buffer.byteLength(rawJsCode, 'utf8');
  const manifestBytes = Buffer.byteLength(manifestJson, 'utf8');

  const fontRawDisplay = subset.fonts.display.byteLength;
  const fontRawBody = subset.fonts.body.byteLength;
  const fontRawMono = subset.fonts.mono.byteLength;
  const fontB64Display = Buffer.byteLength(subset.fonts.display.base64, 'utf8');
  const fontB64Body = Buffer.byteLength(subset.fonts.body.base64, 'utf8');
  const fontB64Mono = Buffer.byteLength(subset.fonts.mono.base64, 'utf8');
  const fontB64Total = fontB64Display + fontB64Body + fontB64Mono;

  const budget: SizeBudgetBreakdown = {
    jsRuntimeAndScenesBytes: Math.max(0, jsBytes - manifestBytes),
    layoutManifestBytes,
    fontRawBytes: {
      display: fontRawDisplay,
      body: fontRawBody,
      mono: fontRawMono,
      total: fontRawDisplay + fontRawBody + fontRawMono,
    },
    fontBase64Bytes: {
      display: fontB64Display,
      body: fontB64Body,
      mono: fontB64Mono,
      total: fontB64Total,
    },
    htmlCssCspBytes: htmlBytes - jsBytes,
    totalBytes: htmlBytes,
    targetBytes: TARGET_HTML_BYTES,
    hardCeilingBytes: HARD_CEILING_BYTES,
    overTarget: htmlBytes > TARGET_HTML_BYTES,
    overCeiling: htmlBytes > HARD_CEILING_BYTES,
  };

  if (budget.overCeiling && !opts.allowOverCeiling) {
    throw new Error(
      `Bundle size ${htmlBytes.toLocaleString()} bytes exceeds hard ceiling of ${HARD_CEILING_BYTES.toLocaleString()} bytes!`,
    );
  }

  return {
    outPath: absOutPath,
    html,
    htmlBytes,
    jsBytes,
    sha256: sha256Hex(html),
    fontBytes: {
      display: fontRawDisplay,
      body: fontRawBody,
      mono: fontRawMono,
    },
    sfntBytes: subset.sfntBytes,
    fontSources: {
      display: subset.fonts.display.sourceName,
      body: subset.fonts.body.sourceName,
      mono: subset.fonts.mono.sourceName,
    },
    glyphCount: subset.glyphCount,
    voiceGlyphCounts: subset.voiceGlyphCounts,
    layoutCount: Object.keys(layoutResult.layouts).length,
    scriptHash,
    styleHash,
    buildTimeMs: Math.round(performance.now() - t0),
    budget,
    watchedFiles: astResult.watchedFiles,
    diagnostics: astResult.diagnostics,
  };
}

export async function buildSingleFileDeck(opts: BuildDeckOptions): Promise<BuildDeckResult> {
  const result = await compileDeckBundle(opts);
  fs.mkdirSync(path.dirname(result.outPath), { recursive: true });
  fs.writeFileSync(result.outPath, result.html, 'utf8');
  return result;
}
