import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { buildTimeline, TICKS_PER_SECOND } from '../../core/dist/player/clock.js';
import { SceneScope, SharedResourceRegistry } from '../../core/dist/player/scope.js';
import { ChangePPTAudioEngine, resolveCueOffsetSec } from '../../core/dist/audio/engine.js';
import { extractDeckAST } from '../dist/compiler/ast-extractor.js';
import { breakLinesKinsokuEm, computeDeckLayouts } from '../dist/compiler/layout.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CLI_BIN = path.resolve(__dirname, '../dist/bin.js');
const REPO_ROOT = path.resolve(__dirname, '../../..');

function runCLI(args, cwd = REPO_ROOT) {
  return spawnSync(process.execPath, [CLI_BIN, ...args], {
    cwd,
    encoding: 'utf8',
    timeout: 90_000,
  });
}

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `changeppt-w2-${prefix}-`));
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

test('W2 P1-5: AST recursive spread flattening (last property wins) & nested non-static spread rejection', () => {
  const dir = makeTempDir('spread-w2');
  try {
    // Case 1: Named object spread AFTER explicit property overrides it (JS evaluation order)
    writeDeck(dir, {
      'scenes/override.ts': `import { defineScene } from '@changeppt/core';
const T = {
  lead: { kind: 'copy', value: { zh: '来自展开对象的新文案', en: 'From spread' }, style: { voice: 'display', size: 60, color: '#fff' } },
};
const OVERRIDE_BEATS = [
  { id: 's1', enterSec: 0.5, holdSec: 1.2 },
];
const BASE = { beats: OVERRIDE_BEATS };
export default defineScene({
  id: 'override-scene',
  title: { zh: '覆盖测试', en: 'Override Test' },
  text: {
    lead: { kind: 'copy', value: { zh: '旧文案', en: 'Old copy' }, style: { voice: 'display', size: 60, color: '#fff' } },
    ...T,
  },
  beats: [{ id: 'old-beat', enterSec: 1.0, holdSec: 1.0 }],
  ...BASE,
}, () => ({ sample() {} }));
`,
      'deck.ts': `import { defineDeck } from '@changeppt/core';
import s from './scenes/override.js';
export default defineDeck({ id: 'w2-spread-ok', title: 'W2 Spread OK', scenes: [s] });
`,
    });
    const okRes = extractDeckAST(path.join(dir, 'deck.ts'));
    assert.equal(okRes.hasErrors, false, JSON.stringify(okRes.diagnostics));
    assert.equal(okRes.deck.scenes[0].text.lead.value.zh, '来自展开对象的新文案');
    assert.equal(okRes.deck.scenes[0].beats.length, 1);
    assert.equal(okRes.deck.scenes[0].beats[0].id, 's1');
    assert.equal(okRes.deck.scenes[0].beats[0].enterSec, 0.5);
    assert.equal(okRes.deck.scenes[0].beats[0].holdSec, 1.2);

    // Case 2: Nested non-static spread MUST be rejected with E_DYNAMIC_EXPR and exact file:line:col
    writeDeck(dir, {
      'scenes/nested-dyn.ts': `import { defineScene } from '@changeppt/core';
function dyn() { return {}; }
export default defineScene({
  id: 'nested-dyn',
  title: 'Nested Dynamic',
  text: {
    ...{ ...dyn() },
    lead: { kind: 'copy', value: 'Hi', style: { voice: 'display', size: 40, color: '#fff' } },
  },
  beats: [{ id: 'b1', enterSec: 0.4, holdSec: 0.8 }],
}, () => ({ sample() {} }));
`,
      'deck-dyn.ts': `import { defineDeck } from '@changeppt/core';
import s from './scenes/nested-dyn.js';
export default defineDeck({ id: 'w2-spread-bad', title: 'W2 Spread Bad', scenes: [s] });
`,
    });
    const badRes = extractDeckAST(path.join(dir, 'deck-dyn.ts'));
    assert.equal(badRes.hasErrors, true);
    const err = badRes.diagnostics.find((d) => d.code === 'E_DYNAMIC_EXPR');
    assert.ok(err, `Expected E_DYNAMIC_EXPR, got ${JSON.stringify(badRes.diagnostics)}`);
    assert.ok(err.line > 0 && err.col > 0, `Expected exact line:col, got ${err.line}:${err.col}`);
  } finally {
    rmSafe(dir);
  }
});

test('W2 P1-5 & P1-9: enterSec/holdSec runtime compatibility + audio identifier, spread, duplicate ID & beatId validation', () => {
  // Runtime buildTimeline accepts enterSec/holdSec seamlessly
  const tl = buildTimeline({
    id: 'sec-deck',
    title: 'Sec Deck',
    scenes: [
      {
        id: 'sc1',
        title: 'S1',
        text: {},
        beats: [{ id: 'b1', enterSec: 0.5, holdSec: 1.5 }],
        mount: () => ({ sample() {} }),
      },
    ],
  });
  assert.equal(tl.scenes[0].beats[0].settleTick, Math.round(0.5 * TICKS_PER_SECOND));
  assert.equal(tl.scenes[0].durationTicks, Math.round(2.0 * TICKS_PER_SECOND));

  // AST validates audio: cues identifier, cue spreads, duplicate IDs, empty IDs, and non-string beatId
  const dir = makeTempDir('audio-ast');
  try {
    writeDeck(dir, {
      'scenes/bad-audio.ts': `import { defineScene } from '@changeppt/core';
const BASE_CUE = { kind: 'foley', instrument: 'whoosh' };
const cues = [
  { id: 'dup', ...BASE_CUE, beatId: 'b1' },
  { id: 'dup', kind: 'synth', instrument: 'bell', beatId: 123 as any },
  { id: '   ', kind: 'foley', instrument: 'tick' },
];
export default defineScene({
  id: 'bad-audio',
  title: 'Bad Audio',
  text: {
    h: { kind: 'copy', value: 'Hello', style: { voice: 'display', size: 40, color: '#fff' } },
  },
  beats: [{ id: 'b1', enterSec: 0.5, holdSec: 1.0 }],
  audio: cues,
}, () => ({ sample() {} }));
`,
      'deck.ts': `import { defineDeck } from '@changeppt/core';
import s from './scenes/bad-audio.js';
export default defineDeck({ id: 'bad-audio-deck', title: 'Bad Audio', scenes: [s] });
`,
    });
    const res = extractDeckAST(path.join(dir, 'deck.ts'));
    assert.equal(res.hasErrors, true);
    const codes = res.diagnostics.map((d) => d.code);
    assert.ok(codes.includes('E_DUPLICATE_AUDIO_CUE_ID'), `Expected E_DUPLICATE_AUDIO_CUE_ID in ${JSON.stringify(res.diagnostics)}`);
    assert.ok(codes.includes('E_INVALID_AUDIO_CUE'), `Expected E_INVALID_AUDIO_CUE in ${JSON.stringify(res.diagnostics)}`);
  } finally {
    rmSafe(dir);
  }
});

test('W2 P1-6: NBSP non-breaking preservation, mono CJK fallback width & corporate-takeover custom glyph extraction', () => {
  // NBSP must never be stripped or broken across lines
  const linesEn = breakLinesKinsokuEm('Measure 100\u00A0ms latency carefully', {
    maxWidthEm: 11,
    cjkLatinSpacing: false,
  });
  assert.ok(
    linesEn.some((l) => l.includes('100\u00A0ms')),
    `Expected NBSP token "100\\u00A0ms" to stay unbroken in ${JSON.stringify(linesEn)}`,
  );

  const linesZh = breakLinesKinsokuEm('请保持第\u00A01\u00A0章完整', {
    maxWidthEm: 5.5,
    cjkLatinSpacing: true,
  });
  assert.ok(
    linesZh.some((l) => l.includes('第\u00A01\u00A0章')),
    `Expected NBSP CJK token to stay unbroken in ${JSON.stringify(linesZh)}`,
  );

  // Mono voice splits ASCII (measured by shapers.mono) vs CJK (measured by shapers.body)
  const makeMockShaper = (asciiW, cjkW) => ({
    metrics: { unitsPerEm: 1000, ascender: 880, descender: -120, lineGap: 0, ascenderEm: 0.88, descenderEm: -0.12, lineGapEm: 0 },
    measureWidthEm(s) {
      let w = 0;
      for (const ch of s) w += (ch.codePointAt(0) ?? 0) <= 0x7f ? asciiW : cjkW;
      return w;
    },
  });
  const computed = computeDeckLayouts(
    {
      id: 'mono-cjk',
      file: 'deck.ts',
      title: { zh: 't', en: 't', all: ['t'] },
      defaultLocale: 'zh',
      locales: ['zh'],
      fonts: {},
      customTransitions: [],
      scenes: [
        {
          id: 's1',
          file: 's1.ts',
          line: 1,
          col: 1,
          title: { zh: 't', en: 't', all: ['t'] },
          beats: [{ id: 'b1', enterSec: 0.5, holdSec: 1, file: 's1.ts', line: 1, col: 1 }],
          text: {
            m: {
              id: 'm',
              kind: 'copy',
              value: { zh: 'AB中文', all: ['AB中文'] },
              style: { voice: 'mono', size: 100, color: '#fff', maxWidth: 1000 },
              animate: 'run',
              file: 's1.ts',
              line: 1,
              col: 1,
            },
          },
        },
      ],
    },
    {
      display: makeMockShaper(0.5, 1.0),
      body: makeMockShaper(0.5, 1.0), // real CJK width = 1.0 em
      mono: makeMockShaper(0.6, 0.2), // .notdef width = 0.2 em (MUST NOT be used for CJK!)
    },
  );
  const layout = computed.layouts['s1:m:zh'];
  assert.ok(layout, 'Expected mono layout entry');
  // Expected: 2 ASCII (2 * 0.6 = 1.2) + optical gap (0.14) + 2 CJK from body (2 * 1.0 = 2.0) = 3.34 em
  assert.ok(
    Math.abs(layout.lines[0].widthEm - 3.34) < 0.01,
    `Expected mono CJK fallback width ~3.34 em, got ${layout.lines[0].widthEm}`,
  );

  // Corporate takeover custom static string options extracted into glyph closure
  const dir = makeTempDir('corp-glyph');
  try {
    writeDeck(dir, {
      'scenes/corp.ts': `import { defineScene } from '@changeppt/core';
import { createCorporateTakeover } from '@changeppt/core/primitives/corporate-takeover';
export default defineScene({
  id: 'corp',
  title: 'Corp',
  text: { h: { kind: 'copy', value: 'Hi', style: { voice: 'display', size: 40, color: '#fff' } } },
  beats: [{ id: 'b1', enterSec: 0.5, holdSec: 1 }],
}, (ctx) => {
  createCorporateTakeover(ctx, {
    boringTitle: { zh: '独特旧词甲', en: 'UniqueBoring' },
    takeoverTitle: { zh: '独特新词乙', en: 'UniqueTakeover' },
  });
  return { sample() {} };
});
`,
      'deck.ts': `import { defineDeck } from '@changeppt/core';
import corp from './scenes/corp.js';
export default defineDeck({ id: 'corp-deck', title: 'Corp', scenes: [corp] });
`,
    });
    const res = extractDeckAST(path.join(dir, 'deck.ts'));
    assert.equal(res.hasErrors, false, JSON.stringify(res.diagnostics));
    for (const ch of ['独', '特', '甲', '乙']) {
      assert.ok(res.voiceGlyphs.display.includes(ch), `Missing "${ch}" in display glyphs`);
      assert.ok(res.voiceGlyphs.body.includes(ch), `Missing "${ch}" in body glyphs`);
    }
  } finally {
    rmSafe(dir);
  }
});

test('W2 P1-7 & P2: resolveCueOffsetSec, disposed SceneScope.useShared guard, and zero Microsoft YaHei', () => {
  assert.equal(resolveCueOffsetSec({ offsetSec: 0.25 }), 0.25);
  assert.equal(resolveCueOffsetSec({ offsetTicks: 24_000 }), 0.5);
  assert.equal(resolveCueOffsetSec({}), 0);

  const registry = new SharedResourceRegistry();
  const scope = new SceneScope('s-disposed', registry);
  scope.dispose();
  assert.throws(() => scope.useShared('k', () => ({ dispose() {} })), /disposed SceneScope/);

  // Ensure zero "Microsoft YaHei" remains in core/cli source trees
  const hits = [];
  const walk = (dir) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) walk(full);
      else if (ent.name.endsWith('.ts') && fs.readFileSync(full, 'utf8').includes('Microsoft YaHei')) {
        hits.push(full);
      }
    }
  };
  walk(path.join(REPO_ROOT, 'packages', 'core', 'src'));
  walk(path.join(REPO_ROOT, 'packages', 'cli', 'src'));
  assert.deepEqual(hits, [], `Unexpected Microsoft YaHei references: ${hits.join(', ')}`);
});

test('W2 P2: Directory auto-resolution for check <dir> and build <dir>', () => {
  const dir = makeTempDir('dir-arg');
  const emptyDir = makeTempDir('dir-empty');
  try {
    const init = runCLI(['init', dir]);
    assert.equal(init.status, 0, init.stderr || init.stdout);

    const chk = runCLI(['check', dir]);
    assert.equal(chk.status, 0, `check <dir> failed:\n${chk.stdout}\n${chk.stderr}`);

    const bld = runCLI(['build', dir]);
    assert.equal(bld.status, 0, `build <dir> failed:\n${bld.stdout}\n${bld.stderr}`);
    assert.ok(fs.existsSync(path.join(dir, 'dist', 'index.html')));

    const badChk = runCLI(['check', emptyDir]);
    assert.notEqual(badChk.status, 0, 'Expected error when <dir>/deck.ts does not exist');
    assert.ok((badChk.stderr + badChk.stdout).includes('does not contain a deck.ts'));
  } finally {
    rmSafe(dir);
    rmSafe(emptyDir);
  }
});

test('W3: Circular spread emits diagnostic cleanly without stack overflow', () => {
  const dir = makeTempDir('w3-circular');
  try {
    writeDeck(dir, {
      'scenes/cyc.ts': `import { defineScene } from '@changeppt/core';
const a = { ...b };
const b = { ...a };
export default defineScene({
  ...a,
  id: 'cyc',
  title: 'Cycle',
  text: { h: { kind: 'copy', value: 'Hi', style: { voice: 'display', size: 40, color: '#fff' } } },
  beats: [{ id: 'b1', enterSec: 0.5, holdSec: 1 }],
}, () => ({ sample() {} }));
`,
      'deck.ts': `import { defineDeck } from '@changeppt/core';
import cyc from './scenes/cyc.js';
export default defineDeck({ id: 'cyc-deck', title: 'Cycle', scenes: [cyc] });
`,
    });
    const res = extractDeckAST(path.join(dir, 'deck.ts'));
    assert.equal(res.hasErrors, true);
    const circ = res.diagnostics.find((d) => d.code === 'E_CIRCULAR_SPREAD');
    assert.ok(circ, `Expected E_CIRCULAR_SPREAD, got: ${JSON.stringify(res.diagnostics)}`);
    assert.ok(circ.line > 0 && circ.col > 0, `Expected file:line:col on diagnostic: ${JSON.stringify(circ)}`);
  } finally {
    rmSafe(dir);
  }
});

test('W3: Static member-access spread resolves overrides & catches duplicate cue IDs; dynamic member spread rejected', () => {
  const dir = makeTempDir('w3-member-spread');
  try {
    // Case A: Static member-access spread ...parts.base overrides beats/audio & catches duplicate cue ID
    writeDeck(dir, {
      'scenes/dup.ts': `import { defineScene } from '@changeppt/core';
const parts = {
  base: {
    audio: [
      { id: 'c1', kind: 'foley', instrument: 'click', beatId: 'b1' },
      { id: 'c1', kind: 'foley', instrument: 'whoosh', beatId: 'b1' },
    ],
  },
};
export default defineScene({
  id: 'dup-audio',
  title: 'Dup Audio',
  text: { h: { kind: 'copy', value: 'Hi', style: { voice: 'display', size: 40, color: '#fff' } } },
  beats: [{ id: 'b1', enterSec: 0.5, holdSec: 1 }],
  audio: [{ id: 'orig', kind: 'foley', instrument: 'tick', beatId: 'b1' }],
  ...parts.base,
}, () => ({ sample() {} }));
`,
      'deck.ts': `import { defineDeck } from '@changeppt/core';
import dup from './scenes/dup.js';
export default defineDeck({ id: 'mem-deck', title: 'Member', scenes: [dup] });
`,
    });
    const resDup = extractDeckAST(path.join(dir, 'deck.ts'));
    assert.equal(resDup.hasErrors, true);
    assert.ok(
      resDup.diagnostics.some((d) => d.code === 'E_DUPLICATE_AUDIO_CUE_ID'),
      `Expected E_DUPLICATE_AUDIO_CUE_ID from trailing ...parts.base, got: ${JSON.stringify(resDup.diagnostics)}`,
    );

    // Case B: Static element-access spread ...parts['override'] resolves cleanly
    const dirOk = makeTempDir('w3-member-ok');
    try {
      writeDeck(dirOk, {
        'scenes/ok.ts': `import { defineScene } from '@changeppt/core';
const parts = {
  override: {
    title: { zh: '成员展开标题', en: 'Member Spread Title' },
    beats: [{ id: 'm1', enterSec: 0.4, holdSec: 0.8 }],
  },
};
export default defineScene({
  id: 'mem-ok',
  title: 'Old',
  text: { h: { kind: 'copy', value: 'OK', style: { voice: 'display', size: 40, color: '#fff' } } },
  beats: [{ id: 'old', enterSec: 0.5, holdSec: 1 }],
  ...parts['override'],
}, () => ({ sample() {} }));
`,
        'deck.ts': `import { defineDeck } from '@changeppt/core';
import okScene from './scenes/ok.js';
export default defineDeck({ id: 'mem-ok-deck', title: 'Member OK', scenes: [okScene] });
`,
      });
      const resOk = extractDeckAST(path.join(dirOk, 'deck.ts'));
      assert.equal(resOk.hasErrors, false, JSON.stringify(resOk.diagnostics));
      assert.equal(resOk.deck.scenes[0].beats[0].id, 'm1');
      assert.ok(resOk.voiceGlyphs.display.includes('展'));
    } finally {
      rmSafe(dirOk);
    }

    // Case C: Dynamic/unresolvable member-access spread emits E_DYNAMIC_EXPR with line/col
    const dirDyn = makeTempDir('w3-member-dyn');
    try {
      writeDeck(dirDyn, {
        'scenes/dyn.ts': `import { defineScene } from '@changeppt/core';
declare function getParts(): { base: Record<string, unknown> };
export default defineScene({
  id: 'mem-dyn',
  title: 'Dyn',
  text: { h: { kind: 'copy', value: 'Hi', style: { voice: 'display', size: 40, color: '#fff' } } },
  beats: [{ id: 'b1', enterSec: 0.5, holdSec: 1 }],
  ...getParts().base,
}, () => ({ sample() {} }));
`,
        'deck.ts': `import { defineDeck } from '@changeppt/core';
import dyn from './scenes/dyn.js';
export default defineDeck({ id: 'mem-dyn-deck', title: 'Dyn', scenes: [dyn] });
`,
      });
      const resDyn = extractDeckAST(path.join(dirDyn, 'deck.ts'));
      assert.equal(resDyn.hasErrors, true);
      const dynDiag = resDyn.diagnostics.find((d) => d.code === 'E_DYNAMIC_EXPR');
      assert.ok(dynDiag, `Expected E_DYNAMIC_EXPR, got: ${JSON.stringify(resDyn.diagnostics)}`);
      assert.ok(dynDiag.line > 0 && dynDiag.col > 0);
    } finally {
      rmSafe(dirDyn);
    }
  } finally {
    rmSafe(dir);
  }
});

test('W3: deck.scenes array spread and inline mount(ctx) method pass check', () => {
  const dir = makeTempDir('w3-scenes-spread');
  try {
    writeDeck(dir, {
      'scenes/s1.ts': `import { defineScene } from '@changeppt/core';
export default defineScene({
  id: 's1',
  title: 'Scene One',
  text: { h: { kind: 'copy', value: 'One', style: { voice: 'display', size: 40, color: '#fff' } } },
  beats: [{ id: 'b1', enterSec: 0.5, holdSec: 1 }],
  mount(ctx) {
    void ctx;
    return { sample() {} };
  },
});
`,
      'scenes/s2.ts': `import { defineScene } from '@changeppt/core';
export default defineScene({
  id: 's2',
  title: 'Scene Two',
  text: { h: { kind: 'copy', value: 'Two', style: { voice: 'display', size: 40, color: '#fff' } } },
  beats: [{ id: 'b1', enterSec: 0.5, holdSec: 1 }],
}, () => ({ sample() {} }));
`,
      'deck.ts': `import { defineDeck } from '@changeppt/core';
import s1 from './scenes/s1.js';
import s2 from './scenes/s2.js';
const coreScenes = [s1];
export default defineDeck({ id: 'spread-scenes', title: 'Spread', scenes: [...coreScenes, s2] });
`,
    });
    const res = extractDeckAST(path.join(dir, 'deck.ts'));
    assert.equal(res.hasErrors, false, JSON.stringify(res.diagnostics));
    assert.deepEqual(res.deck.scenes.map((s) => s.id), ['s1', 's2']);
  } finally {
    rmSafe(dir);
  }
});

test('W3: enterSec / holdSec safe-integer tick overflow rejected with E_INVALID_BEAT_DURATION', () => {
  const dir = makeTempDir('w3-tick-overflow');
  try {
    writeDeck(dir, {
      'scenes/ovf.ts': `import { defineScene } from '@changeppt/core';
export default defineScene({
  id: 'ovf',
  title: 'Overflow',
  text: { h: { kind: 'copy', value: 'Hi', style: { voice: 'display', size: 40, color: '#fff' } } },
  beats: [{ id: 'b1', enterSec: 1e308, holdSec: 1 }],
}, () => ({ sample() {} }));
`,
      'deck.ts': `import { defineDeck } from '@changeppt/core';
import ovf from './scenes/ovf.js';
export default defineDeck({ id: 'ovf-deck', title: 'Overflow', scenes: [ovf] });
`,
    });
    const res = extractDeckAST(path.join(dir, 'deck.ts'));
    assert.equal(res.hasErrors, true);
    const diag = res.diagnostics.find((d) => d.code === 'E_INVALID_BEAT_DURATION');
    assert.ok(diag, `Expected E_INVALID_BEAT_DURATION, got: ${JSON.stringify(res.diagnostics)}`);
    assert.ok(diag.line > 0 && diag.col > 0);
  } finally {
    rmSafe(dir);
  }
});

test('W3: createCorporateTakeover aliased import with function-local const captures CJK glyphs', () => {
  const dir = makeTempDir('w3-takeover-alias');
  try {
    writeDeck(dir, {
      'scenes/corp.ts': `import { defineScene } from '@changeppt/core';
import { createCorporateTakeover as makeTakeover } from '@changeppt/core/primitives/corporate-takeover';
export default defineScene({
  id: 'corp-alias',
  title: 'Corp Alias',
  text: { h: { kind: 'copy', value: 'Hi', style: { voice: 'display', size: 40, color: '#fff' } } },
  beats: [{ id: 'b1', enterSec: 0.5, holdSec: 1 }],
}, (ctx) => {
  const localPrefix = '匠心';
  const localOpts = {
    boringTitle: { zh: localPrefix + '旧标丙', en: 'LocalOld' },
    takeoverTitle: { zh: '重构新标丁', en: 'LocalNew' },
  };
  makeTakeover(ctx, localOpts);
  return { sample() {} };
});
`,
      'deck.ts': `import { defineDeck } from '@changeppt/core';
import corp from './scenes/corp.js';
export default defineDeck({ id: 'corp-alias-deck', title: 'Corp Alias', scenes: [corp] });
`,
    });
    const res = extractDeckAST(path.join(dir, 'deck.ts'));
    assert.equal(res.hasErrors, false, JSON.stringify(res.diagnostics));
    for (const ch of ['匠', '心', '丙', '丁']) {
      assert.ok(res.voiceGlyphs.display.includes(ch), `Missing "${ch}" in display glyphs`);
      assert.ok(res.voiceGlyphs.body.includes(ch), `Missing "${ch}" in body glyphs`);
    }
  } finally {
    rmSafe(dir);
  }
});

test('W3: AudioEngine cancels queued transition one-shots when returning to the same (sceneId, beatId)', () => {
  const sources = [];
  const makeParam = (initial = 1) => ({
    value: initial,
    events: [],
    cancelScheduledValues(t) { this.events.push(['cancel', t]); },
    setValueAtTime(v, t) { this.value = v; this.events.push(['set', v, t]); },
    linearRampToValueAtTime(v, t) { this.value = v; this.events.push(['ramp', v, t]); },
  });
  const makeNode = () => ({
    gain: makeParam(1),
    pan: makeParam(0),
    threshold: makeParam(0),
    knee: makeParam(0),
    ratio: makeParam(1),
    attack: makeParam(0),
    release: makeParam(0),
    curve: null,
    oversample: 'none',
    normalize: false,
    buffer: null,
    connect() { return this; },
    disconnect() {},
  });
  const fakeCtx = {
    state: 'running',
    currentTime: 10.0,
    sampleRate: 48000,
    destination: makeNode(),
    createGain: () => makeNode(),
    createStereoPanner: () => makeNode(),
    createConvolver: () => makeNode(),
    createDynamicsCompressor: () => makeNode(),
    createWaveShaper: () => makeNode(),
    createBuffer: (ch, len, sr) => ({
      numberOfChannels: ch,
      length: len,
      sampleRate: sr,
      getChannelData: () => new Float32Array(len),
      copyToChannel: () => {},
    }),
    createBufferSource() {
      const src = {
        ...makeNode(),
        playbackRate: makeParam(1),
        onended: null,
        startedAt: null,
        stoppedAt: null,
        start(when) { this.startedAt = when; },
        stop(when) { this.stoppedAt = when; },
      };
      sources.push(src);
      return src;
    },
    resume: async () => {},
    close: async () => {},
  };

  const engine = new ChangePPTAudioEngine(false);
  try {
    engine.ctx = fakeCtx;
    engine.unlocked = true;
    engine.bus = {
      dryBus: makeNode(),
      hallSend: makeNode(),
      roomSend: makeNode(),
      hallConvolver: makeNode(),
      roomConvolver: makeNode(),
      hallReturn: makeNode(),
      roomReturn: makeNode(),
      compressor: makeNode(),
      shaper: makeNode(),
      masterGain: makeNode(),
    };

    const cues = [
      { id: 'tr-delay', kind: 'foley', instrument: 'whoosh', trigger: 'transition', offsetSec: 2.0 },
    ];

    // Enter (s1, b1)
    engine.onTimelineEnter('s1', 'b1', cues, null);
    assert.equal(sources.length, 0);

    // Enter s1's exit transition -> schedules delayed transition one-shot at t = 12.0 (> 10.0)
    engine.onTimelineEnter('s1', 'b1', cues, 'fold');
    assert.equal(sources.length, 1);
    assert.equal(sources[0].startedAt, 12.0);
    assert.equal(sources[0].stoppedAt, null);

    // Return from transition back to the EXACT SAME (s1, b1)
    engine.onTimelineEnter('s1', 'b1', cues, null);
    assert.equal(sources[0].stoppedAt, 10.0, 'Expected queued transition one-shot to be cancelled immediately on transition return');
  } finally {
    engine.dispose();
  }
});
