import fs from 'node:fs';
import path from 'node:path';
import {
  extractDeckAST,
  formatDiagnostic,
  type CompilerDiagnostic,
} from '../compiler/ast-extractor.js';
import { resolveFontFile, type FontVoice } from '../compiler/fonts.js';

export function resolveDeckFilePath(inputPath: string): string {
  const abs = path.resolve(inputPath);
  if (fs.existsSync(abs) && fs.statSync(abs).isDirectory()) {
    const candidate = path.join(abs, 'deck.ts');
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return candidate;
    }
    throw new Error(`Directory "${abs}" does not contain a deck.ts file.`);
  }
  return abs;
}

export interface CheckCommandArgs {
  deckPath: string;
  fontsDir?: string;
  json?: boolean;
}

export interface CheckCommandResult {
  ok: boolean;
  deckPath: string;
  sceneCount: number;
  glyphCounts: Record<FontVoice, number>;
  fonts: Record<FontVoice, { ok: boolean; source?: string; error?: string }>;
  diagnostics: CompilerDiagnostic[];
}

export async function runCheckCommand(args: CheckCommandArgs): Promise<CheckCommandResult> {
  const absDeckPath = resolveDeckFilePath(args.deckPath);
  const projectDir = path.dirname(absDeckPath);
  const cwd = process.cwd();

  const ast = extractDeckAST(absDeckPath);
  const diagnostics: CompilerDiagnostic[] = [...ast.diagnostics];
  const fonts = {} as Record<FontVoice, { ok: boolean; source?: string; error?: string }>;

  for (const voice of ['display', 'body', 'mono'] as const) {
    try {
      const hit = resolveFontFile(voice, projectDir, {
        explicitPath: ast.deck?.fonts?.[voice],
        fontsDir: args.fontsDir,
      });
      fonts[voice] = { ok: true, source: hit.sourceName };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      fonts[voice] = { ok: false, error: msg };
      diagnostics.push({
        severity: 'error',
        code: 'E_FONT_MISSING',
        message: msg,
        file: absDeckPath,
        line: 1,
        col: 1,
      });
    }
  }

  const ok = !diagnostics.some((d) => d.severity === 'error');
  const result: CheckCommandResult = {
    ok,
    deckPath: absDeckPath,
    sceneCount: ast.deck?.scenes.length ?? 0,
    glyphCounts: {
      display: Array.from(ast.voiceGlyphs.display).length,
      body: Array.from(ast.voiceGlyphs.body).length,
      mono: Array.from(ast.voiceGlyphs.mono).length,
    },
    fonts,
    diagnostics,
  };

  if (args.json) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    const warningCount = diagnostics.filter((d) => d.severity === 'warning').length;
    if (ok) {
      const warnSuffix = warningCount > 0 ? `, ${warningCount} warning(s)` : '';
      console.log(`[changeppt check] PASS — ${result.sceneCount} scene(s) validated statically (0 errors${warnSuffix})`);
      console.log(
        `  Glyphs : display=${result.glyphCounts.display}, body=${result.glyphCounts.body}, mono=${result.glyphCounts.mono}`,
      );
      console.log(
        `  Fonts  : display=${fonts.display.source}, body=${fonts.body.source}, mono=${fonts.mono.source}`,
      );
    } else {
      console.error(`[changeppt check] FAIL — ${diagnostics.filter((d) => d.severity === 'error').length} error(s)${warningCount > 0 ? `, ${warningCount} warning(s)` : ''}`);
    }
    for (const d of diagnostics) {
      const line = formatDiagnostic(d, cwd);
      if (d.severity === 'error') console.error(`  ${line}`);
      else console.warn(`  ${line}`);
    }
  }

  return result;
}
