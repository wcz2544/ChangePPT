import path from 'node:path';
import {
  buildSingleFileDeck,
  DeckCompileError,
  type BuildDeckResult,
} from '../compiler/bundler.js';
import { formatDiagnostic } from '../compiler/ast-extractor.js';
import { resolveDeckFilePath } from './check.js';

export interface BuildCommandArgs {
  deckPath: string;
  outPath?: string;
  fontsDir?: string;
  json?: boolean;
}

function fmtBytes(n: number): string {
  return `${n.toLocaleString().padStart(10)} B (${(n / 1024).toFixed(1).padStart(6)} KiB)`;
}

export async function runBuildCommand(args: BuildCommandArgs): Promise<BuildDeckResult | null> {
  const deckPath = resolveDeckFilePath(args.deckPath);
  const outPath = args.outPath
    ? path.resolve(args.outPath)
    : path.join(path.dirname(deckPath), 'dist', 'index.html');

  let res: BuildDeckResult;
  try {
    res = await buildSingleFileDeck({
      deckPath,
      outPath,
      fontsDir: args.fontsDir,
    });
  } catch (err) {
    if (err instanceof DeckCompileError) {
      if (args.json) {
        console.log(
          JSON.stringify(
            {
              ok: false,
              diagnostics: err.diagnostics,
            },
            null,
            2,
          ),
        );
      } else {
        console.error(`[changeppt build] FAIL — ${err.diagnostics.filter((d) => d.severity === 'error').length} error(s)`);
        for (const d of err.diagnostics) {
          console.error(`  ${formatDiagnostic(d, process.cwd())}`);
        }
      }
      process.exitCode = 1;
      return null;
    }
    throw err;
  }

  const b = res.budget;
  if (args.json) {
    console.log(
      JSON.stringify(
        {
          ok: !b.overCeiling,
          outPath: res.outPath,
          sha256: res.sha256,
          buildTimeMs: res.buildTimeMs,
          glyphCount: res.glyphCount,
          voiceGlyphCounts: res.voiceGlyphCounts,
          layoutCount: res.layoutCount,
          fontSources: res.fontSources,
          sfntBytes: res.sfntBytes,
          scriptHash: res.scriptHash,
          styleHash: res.styleHash,
          budget: b,
        },
        null,
        2,
      ),
    );
    return res;
  }

  console.log(`[changeppt build] OK in ${res.buildTimeMs} ms`);
  console.log(`  Output  : ${res.outPath}`);
  console.log(`  SHA-256 : ${res.sha256}`);
  console.log(`  Glyphs  : ${res.glyphCount} total (display=${res.voiceGlyphCounts.display}, body=${res.voiceGlyphCounts.body}, mono=${res.voiceGlyphCounts.mono}) | ${res.layoutCount} baked layouts`);
  console.log(`  CSP     : script sha256-${res.scriptHash.slice(0, 12)}... | style sha256-${res.styleHash.slice(0, 12)}...`);
  console.log(`  Size Budget Breakdown:`);
  console.log(`    JS runtime+scenes     : ${fmtBytes(b.jsRuntimeAndScenesBytes)}`);
  console.log(`    WOFF2 display raw/b64 : ${res.fontBytes.display.toLocaleString()} B / ${b.fontBase64Bytes.display.toLocaleString()} B (${res.fontSources.display})`);
  console.log(`    WOFF2 body raw/b64    : ${res.fontBytes.body.toLocaleString()} B / ${b.fontBase64Bytes.body.toLocaleString()} B (${res.fontSources.body})`);
  console.log(`    WOFF2 mono raw/b64    : ${res.fontBytes.mono.toLocaleString()} B / ${b.fontBase64Bytes.mono.toLocaleString()} B (${res.fontSources.mono})`);
  console.log(`    Layout/manifest JSON  : ${fmtBytes(b.layoutManifestBytes)}`);
  console.log(`    HTML / CSS / CSP      : ${fmtBytes(b.htmlCssCspBytes)}`);
  console.log(`    --------------------------------------------------`);
  const pctTarget = ((b.totalBytes / b.targetBytes) * 100).toFixed(1);
  const pctCeiling = ((b.totalBytes / b.hardCeilingBytes) * 100).toFixed(1);
  console.log(
    `    TOTAL                 : ${b.totalBytes.toLocaleString()} B (${(b.totalBytes / (1024 * 1024)).toFixed(2)} MiB) — ${pctTarget}% of 2.2 MiB target | ${pctCeiling}% of 5.0 MB ceiling`,
  );
  if (b.overTarget) {
    console.warn(`  [WARN] Bundle exceeds 2.2 MiB target (${b.targetBytes.toLocaleString()} B).`);
  }

  return res;
}
