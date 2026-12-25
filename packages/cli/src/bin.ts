#!/usr/bin/env node
import { runBuildCommand } from './commands/build.js';
import { runCheckCommand } from './commands/check.js';
import { runDevCommand } from './commands/dev.js';
import { runInitCommand } from './commands/init.js';
import { runQACommand } from './commands/qa.js';
import type { BrowserKind, GpuMode } from './qa/browser.js';

function parseFlags(argv: string[]): { positionals: string[]; flags: Record<string, string> } {
  const positionals: string[] = [];
  const flags: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg.startsWith('--')) {
      const eq = arg.indexOf('=');
      if (eq !== -1) {
        flags[arg.slice(2, eq)] = arg.slice(eq + 1);
      } else {
        const key = arg.slice(2);
        const next = argv[i + 1];
        if (next && !next.startsWith('--')) {
          flags[key] = next;
          i += 1;
        } else {
          flags[key] = 'true';
        }
      }
    } else {
      positionals.push(arg);
    }
  }
  return { positionals, flags };
}

function printHelp(): void {
  console.log('ChangePPT CLI');
  console.log('  changeppt init <dir> [--force]');
  console.log('  changeppt check <deck.ts> [--json] [--fonts-dir <dir>]');
  console.log('  changeppt build <deck.ts> [--out <file.html>] [--fonts-dir <dir>] [--json]');
  console.log('  changeppt dev <deck.ts> [--port 4173] [--fonts-dir <dir>]');
  console.log('  changeppt qa <file.html|deck.ts> [--full] [--scene <id>] [--beat <id>] [--browser chrome|edge|chromium] [--gpu d3d11|swiftshader] [--out-dir <dir>] [--quality high|balanced|lean] [--json]');
}

async function main(): Promise<void> {
  const { positionals, flags } = parseFlags(process.argv.slice(2));
  const cmd = positionals[0];
  const target = positionals[1];

  if (!cmd || cmd === 'help' || flags['help']) {
    printHelp();
    process.exitCode = 0;
    return;
  }

  if (cmd === 'init') {
    if (!target) {
      throw new Error('Usage: changeppt init <dir> [--force]');
    }
    await runInitCommand({
      targetDir: target,
      force: flags['force'] === 'true',
    });
    return;
  }

  if (cmd === 'check') {
    if (!target) {
      throw new Error('Usage: changeppt check <deck.ts> [--json] [--fonts-dir <dir>]');
    }
    const res = await runCheckCommand({
      deckPath: target,
      fontsDir: flags['fonts-dir'],
      json: flags['json'] === 'true',
    });
    process.exitCode = res.ok ? 0 : 1;
    return;
  }

  if (cmd === 'build') {
    if (!target) {
      throw new Error('Usage: changeppt build <deck.ts> [--out <output.html>] [--fonts-dir <dir>] [--json]');
    }
    const res = await runBuildCommand({
      deckPath: target,
      outPath: flags['out'],
      fontsDir: flags['fonts-dir'],
      json: flags['json'] === 'true',
    });
    if (!res || res.budget.overCeiling) {
      process.exitCode = 1;
    }
    return;
  }

  if (cmd === 'dev') {
    if (!target) {
      throw new Error('Usage: changeppt dev <deck.ts> [--port 4173] [--fonts-dir <dir>]');
    }
    const port = flags['port'] !== undefined ? Number(flags['port']) : 4173;
    if (!Number.isInteger(port) || port < 0 || port > 65535) {
      throw new Error(`Invalid port: ${flags['port']}`);
    }
    await runDevCommand({
      deckPath: target,
      port,
      fontsDir: flags['fonts-dir'],
    });
    return;
  }

  if (cmd === 'qa') {
    if (!target) {
      throw new Error('Usage: changeppt qa <deck.html|deck.ts> [--full] [--scene <id>] [--beat <id>] [--browser chrome|edge|chromium] [--gpu d3d11|swiftshader] [--out-dir <dir>] [--quality high|balanced|lean] [--json]');
    }
    const ok = await runQACommand({
      htmlPath: target,
      full: flags['full'] === 'true',
      scene: flags['scene'],
      beat: flags['beat'],
      browser: (flags['browser'] as BrowserKind | undefined) ?? 'auto',
      gpu: (flags['gpu'] as GpuMode | undefined) ?? 'd3d11',
      outDir: flags['out-dir'],
      quality: flags['quality'] as 'high' | 'balanced' | 'lean' | undefined,
      json: flags['json'] === 'true',
    });
    process.exitCode = ok ? 0 : 1;
    return;
  }

  console.error(`[changeppt] Unknown command: ${cmd}`);
  printHelp();
  process.exitCode = 1;
}

main().catch((err) => {
  console.error('[changeppt] Error:', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
