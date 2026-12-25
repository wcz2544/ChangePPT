import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { AudioBufferBank, synthesizeNotePCM, FOLEY_IDS, BED_IDS } from '../../core/dist/audio/bank.js';
import { extractDeckAST } from '../dist/compiler/ast-extractor.js';
import { breakLinesKinsokuEm } from '../dist/compiler/layout.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CLI_BIN = path.resolve(__dirname, '../dist/bin.js');
const REPO_ROOT = path.resolve(__dirname, '../../..');
const TSC_BIN = path.join(REPO_ROOT, 'node_modules', 'typescript', 'bin', 'tsc');

function runCLI(args, cwd = REPO_ROOT) {
  return spawnSync(process.execPath, [CLI_BIN, ...args], {
    cwd,
    encoding: 'utf8',
    timeout: 90_000,
  });
}

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `changeppt-w1-${prefix}-`));
}

function rmSafe(dir) {
  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch {
    // best-effort cleanup
  }
}

function writeDeck(dir, files) {
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(dir, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content, 'utf8');
  }
}

test('W1 P0-1: External-dir changeppt init (Chinese+space path) passes tsc, check, build, and single-beat QA', () => {
  const base = makeTempDir('init-ext');
  const dir = path.join(base, '外部 演示 测试');
  try {
    const init = runCLI(['init', dir]);
    assert.equal(init.status, 0, init.stderr || init.stdout);

    const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
    assert.ok(pkg.dependencies['@changeppt/core'].startsWith('file:'), `Expected file: ref, got ${pkg.dependencies['@changeppt/core']}`);
    assert.ok(pkg.devDependencies['@changeppt/cli'].startsWith('file:'), `Expected file: ref, got ${pkg.devDependencies['@changeppt/cli']}`);
    assert.ok(pkg.scripts.check.includes('packages/cli/dist/bin.js'), `Expected direct CLI script, got ${pkg.scripts.check}`);

    // TypeScript check works out-of-the-box without npm install!
    const tsc = spawnSync(process.execPath, [TSC_BIN, '-p', 'tsconfig.json', '--noEmit'], {
      cwd: dir,
      encoding: 'utf8',
      timeout: 30_000,
    });
    assert.equal(tsc.status, 0, `tsc failed:\n${tsc.stdout}\n${tsc.stderr}`);

    // npm.cmd run check & build work out-of-the-box!
    const chk = spawnSync('npm.cmd', ['run', 'check'], { cwd: dir, shell: true, encoding: 'utf8', timeout: 30_000 });
    assert.equal(chk.status, 0, `npm.cmd run check failed:\n${chk.stdout}\n${chk.stderr}`);

    const bld = spawnSync('npm.cmd', ['run', 'build'], { cwd: dir, shell: true, encoding: 'utf8', timeout: 60_000 });
    assert.equal(bld.status, 0, `npm.cmd run build failed:\n${bld.stdout}\n${bld.stderr}`);

    const outHtml = path.join(dir, 'dist', 'index.html');
    assert.ok(fs.existsSync(outHtml), 'Expected built dist/index.html');

    // Full QA passes including single-beat P popup check and real blackout pixel test!
    const qa = runCLI(['qa', outHtml, '--full', '--browser', 'chrome', '--gpu', 'd3d11', '--json']);
    assert.equal(qa.status, 0, `QA failed:\n${qa.stdout}\n${qa.stderr}`);
    const report = JSON.parse(qa.stdout);
    assert.equal(report.passed, true);
    const popupCheck = report.checks.find((c) => c.name === 'presenter_window_P_file_url_sync');
    assert.ok(popupCheck?.passed, `Popup check failed: ${JSON.stringify(popupCheck)}`);
    const blkCheck = report.checks.find((c) => c.name === 'hud_shortcuts_H_N_blackout');
    assert.ok(blkCheck?.passed && blkCheck.detail.includes('blackLuma='), `Blackout check failed: ${JSON.stringify(blkCheck)}`);
  } finally {
    rmSafe(base);
  }
});

test('W1 P1-5: AST extractor honors static spread overrides & rejects non-static spreads', () => {
  const dir = makeTempDir('spread');
  try {
    writeDeck(dir, {
      'scenes/ok.ts': `import { defineScene, secToTicks } from '@changeppt/core';
const BASE_META = { id: 'old-id', title: { zh: '旧标题', en: 'Old Title' } };
const BASE_TEXT = {
  lead: { kind: 'copy', value: { zh: '旧文案', en: 'Old copy' }, style: { voice: 'display', size: 60, color: '#fff' } },
};
export default defineScene({
  ...BASE_META,
  id: 'new-id',
  title: { zh: '新标题', en: 'New Title' },
  text: {
    ...BASE_TEXT,
    lead: { kind: 'copy', value: { zh: '覆盖后的文案', en: 'Overridden copy' }, style: { voice: 'display', size: 60, color: '#fff' } },
  },
  beats: [{ id: 'b1', enterTicks: secToTicks(0.5), holdTicks: secToTicks(1.0) }],
}, () => ({ sample() {} }));
`,
      'deck.ts': `import { defineDeck } from '@changeppt/core';
import ok from './scenes/ok.js';
export default defineDeck({ id: 'spread-ok', title: 'Spread OK', scenes: [ok] });
`,
    });
    const res = extractDeckAST(path.join(dir, 'deck.ts'));
    assert.equal(res.hasErrors, false, JSON.stringify(res.diagnostics));
    assert.equal(res.deck.scenes[0].id, 'new-id');
    assert.equal(res.deck.scenes[0].title.zh, '新标题');
    assert.equal(res.deck.scenes[0].text.lead.value.zh, '覆盖后的文案');

    // Now test non-static spread rejection
    writeDeck(dir, {
      'scenes/bad.ts': `import { defineScene, secToTicks } from '@changeppt/core';
declare function makeDyn(): Record<string, unknown>;
export default defineScene({
  ...makeDyn(),
  id: 'bad',
  title: 'Bad',
  text: {},
  beats: [{ id: 'b1', enterTicks: secToTicks(0.5), holdTicks: secToTicks(1.0) }],
}, () => ({ sample() {} }));
`,
      'deck-bad.ts': `import { defineDeck } from '@changeppt/core';
import bad from './scenes/bad.js';
export default defineDeck({ id: 'spread-bad', title: 'Spread Bad', scenes: [bad] });
`,
    });
    const badRes = extractDeckAST(path.join(dir, 'deck-bad.ts'));
    assert.equal(badRes.hasErrors, true);
    assert.ok(badRes.diagnostics.some((d) => d.code === 'E_DYNAMIC_EXPR' && d.file.endsWith('bad.ts') && d.line > 0));
  } finally {
    rmSafe(dir);
  }
});

test('W1 P1-5 & P1-9: AST validates required enterTicks/holdTicks and scene.audio[] cues', () => {
  const dir = makeTempDir('validate');
  try {
    writeDeck(dir, {
      'scenes/bad.ts': `import { defineScene } from '@changeppt/core';
export default defineScene({
  id: 'bad-audio',
  title: 'Bad Audio',
  text: {
    t: { kind: 'copy', value: 'Hello', style: { voice: 'mono', size: 30, color: '#fff' } },
  },
  beats: [{ id: 'only-beat' }],
  audio: [
    { id: 'c1', kind: 'foley', instrument: 'nonexistent-boom' },
    { id: 'c2', kind: 'synth', instrument: 'bell', beatId: 'missing-beat' },
    { id: 'c3', kind: 'bed', instrument: 'hum', trigger: 'invalid-trigger' },
  ],
}, () => ({ sample() {} }));
`,
      'deck.ts': `import { defineDeck } from '@changeppt/core';
import bad from './scenes/bad.js';
export default defineDeck({ id: 'val-bad', title: 'Val Bad', scenes: [bad] });
`,
    });

    const res = extractDeckAST(path.join(dir, 'deck.ts'));
    assert.equal(res.hasErrors, true);
    const missingEnter = res.diagnostics.find((d) => d.code === 'E_MISSING_FIELD' && d.message.includes('enterTicks'));
    const missingHold = res.diagnostics.find((d) => d.code === 'E_MISSING_FIELD' && d.message.includes('holdTicks'));
    const badInst = res.diagnostics.find((d) => d.code === 'E_INVALID_AUDIO_CUE' && d.message.includes('nonexistent-boom'));
    const badBeat = res.diagnostics.find((d) => d.code === 'E_INVALID_AUDIO_CUE' && d.message.includes('missing-beat'));
    const badTrig = res.diagnostics.find((d) => d.code === 'E_INVALID_AUDIO_CUE' && d.message.includes('invalid-trigger'));
    assert.ok(missingEnter, `Missing enterTicks error: ${JSON.stringify(res.diagnostics)}`);
    assert.ok(missingHold, `Missing holdTicks error: ${JSON.stringify(res.diagnostics)}`);
    assert.ok(badInst && badInst.line > 0, `Missing badInst error: ${JSON.stringify(res.diagnostics)}`);
    assert.ok(badBeat && badBeat.line > 0, `Missing badBeat error: ${JSON.stringify(res.diagnostics)}`);
    assert.ok(badTrig && badTrig.line > 0, `Missing badTrig error: ${JSON.stringify(res.diagnostics)}`);
  } finally {
    rmSafe(dir);
  }
});

test('W1 P1-6: CJK chars inside mono are unioned into body & NBSP/narrow kinsoku stay intact', () => {
  const dir = makeTempDir('mono-cjk');
  try {
    writeDeck(dir, {
      'scenes/mono.ts': `import { defineScene, secToTicks } from '@changeppt/core';
export default defineScene({
  id: 'mono-cjk',
  title: 'Mono',
  text: {
    eyebrow: { kind: 'copy', value: { zh: '终幕测试字', en: 'FINALE' }, style: { voice: 'mono', size: 20, color: '#fff' } },
  },
  beats: [{ id: 'b1', enterTicks: secToTicks(0.4), holdTicks: secToTicks(1.0) }],
}, () => ({ sample() {} }));
`,
      'deck.ts': `import { defineDeck } from '@changeppt/core';
import mono from './scenes/mono.js';
export default defineDeck({ id: 'mono-deck', title: 'Mono', scenes: [mono] });
`,
    });
    const res = extractDeckAST(path.join(dir, 'deck.ts'));
    assert.equal(res.hasErrors, false, JSON.stringify(res.diagnostics));
    for (const ch of '终幕测试字') {
      assert.ok(res.voiceGlyphs.body.includes(ch), `Expected mono CJK char "${ch}" unioned into body font closure`);
    }

    // NBSP must not split A\u00A0B across lines
    const nbspLines = breakLinesKinsokuEm('Hello\u00A0World Test', { maxWidthEm: 5.5, cjkLatinSpacing: false });
    assert.ok(!nbspLines.some((l) => l.endsWith('\u00A0')), `Should not break immediately after NBSP: ${JSON.stringify(nbspLines)}`);

    // Narrow-width kinsoku must keep closing punctuation attached (`中））`)
    const kinLines = breakLinesKinsokuEm('测试（中））完成', { maxWidthEm: 3.0, cjkLatinSpacing: false });
    assert.ok(!kinLines.some((l) => l.startsWith('）')), `Should not start line with closing paren: ${JSON.stringify(kinLines)}`);
    assert.ok(!kinLines.some((l) => l.endsWith('（')), `Should not end line with opening paren: ${JSON.stringify(kinLines)}`);
  } finally {
    rmSafe(dir);
  }
});

test('W1 P1-8: Audio bank DSP invariants (ir.hall tail, zero endpoint clicks, air loop seam < 0.005)', () => {
  const bank = new AudioBufferBank(48_000);
  try {
    // 1. ir.hall has real non-zero diffuse mid-tail (t=2.0..2.5s) and natural end-tail (last 0.5s)
    const hall = bank.getPCMSync('ir.hall');
    const Lhall = hall.channels[0];
    const midStart = Math.floor(2.0 * hall.sampleRate);
    const midEnd = Math.floor(2.5 * hall.sampleRate);
    let midSq = 0;
    for (let i = midStart; i < midEnd; i++) {
      assert.ok(Number.isFinite(Lhall[i]), 'ir.hall sample must be finite');
      midSq += Lhall[i] * Lhall[i];
    }
    const midTailRms = Math.sqrt(midSq / (midEnd - midStart));
    assert.ok(midTailRms > 1e-4, `Expected non-zero ir.hall mid-tail RMS, got ${midTailRms}`);

    const tailStart = Lhall.length - Math.floor(0.5 * hall.sampleRate);
    let sq = 0;
    for (let i = tailStart; i < Lhall.length; i++) {
      const s = Lhall[i];
      assert.ok(Number.isFinite(s), 'ir.hall sample must be finite');
      sq += s * s;
    }
    const tailRms = Math.sqrt(sq / (Lhall.length - tailStart));
    assert.ok(tailRms > 1e-6 && tailRms < midTailRms, `Expected decaying non-zero ir.hall end-tail RMS, got tail=${tailRms}, mid=${midTailRms}`);

    // 2. All foley buffers start & end smoothly (no abrupt click > 0.01)
    for (const id of FOLEY_IDS) {
      const pcm = bank.getPCMSync(`foley:${id}`);
      const L = pcm.channels[0];
      assert.ok(Math.abs(L[0]) < 0.01, `foley:${id} start click: ${L[0]}`);
      assert.ok(Math.abs(L[L.length - 1]) < 0.01, `foley:${id} end click: ${L[L.length - 1]}`);
    }

    // 3. Synth notes (including marimba, bell, keys, reversed pad) have zero endpoint clicks
    for (const id of ['pad', 'bell', 'marimba', 'keys', 'sub']) {
      for (const rev of [false, true]) {
        const [L] = synthesizeNotePCM(id, 60, 0.35, 48_000, rev);
        assert.ok(Math.abs(L[0]) < 0.01, `synth:${id}(rev=${rev}) start click: ${L[0]}`);
        assert.ok(Math.abs(L[L.length - 1]) < 0.01, `synth:${id}(rev=${rev}) end click: ${L[L.length - 1]}`);
      }
    }

    // 4. All beds (especially air) have seamless loop seam < 0.005
    for (const id of BED_IDS) {
      const pcm = bank.getPCMSync(`bed:${id}`);
      const L = pcm.channels[0];
      const R = pcm.channels[1];
      const seamL = Math.abs(L[0] - L[L.length - 1]);
      const seamR = Math.abs(R[0] - R[R.length - 1]);
      assert.ok(seamL < 0.005 && seamR < 0.005, `bed:${id} loop seam jump too high: L=${seamL.toFixed(5)}, R=${seamR.toFixed(5)}`);
    }
  } finally {
    bank.dispose();
  }
});
