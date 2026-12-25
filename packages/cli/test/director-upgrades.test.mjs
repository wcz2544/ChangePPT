import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PNG } from 'pngjs';
import { planFoleyBurst } from '../../core/dist/audio/engine.js';
import { extractDeckAST } from '../dist/compiler/ast-extractor.js';
import { generate480pxPreviewStrip } from '../dist/qa/contact-sheet.js';

function makeTmpProject(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'changeppt-director-upg-'));
  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(dir, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content, 'utf8');
  }
  return dir;
}

test('planFoleyBurst applies deterministic anti-machine-gun micro-detune and gain taper', () => {
  const hits = planFoleyBurst('domino', 0.6, 0, {
    count: 5,
    intervalSec: 0.11,
    gainDecay: 0.9,
    pitchSpreadCents: 40,
  });
  assert.equal(hits.length, 5);
  assert.equal(hits[0].converged, false);
  assert.equal(hits[0].instrument, 'domino');
  assert.equal(hits[0].delaySec, 0);
  assert.ok(Math.abs(hits[1].delaySec - 0.11) < 1e-6);

  // Consecutive hits must not share identical playbackRate (anti-machine-gun)
  assert.notEqual(hits[0].rate, hits[1].rate);
  assert.notEqual(hits[1].rate, hits[2].rate);

  // Gain must monotonically taper across hits
  for (let i = 1; i < hits.length; i++) {
    assert.ok(hits[i].gain < hits[i - 1].gain, `hit ${i} gain should taper below hit ${i - 1}`);
  }

  // Deterministic across repeated invocations
  const hitsAgain = planFoleyBurst('domino', 0.6, 0, {
    count: 5,
    intervalSec: 0.11,
    gainDecay: 0.9,
    pitchSpreadCents: 40,
  });
  assert.deepEqual(hits, hitsAgain);
});

test('planFoleyBurst collapses ultra-dense bursts (< 0.055s) into a single sculpted whoosh', () => {
  const hits = planFoleyBurst('tick', 0.55, 0.1, {
    count: 8,
    intervalSec: 0.03,
  });
  assert.equal(hits.length, 1);
  assert.equal(hits[0].converged, true);
  assert.equal(hits[0].instrument, 'whoosh');
  assert.equal(hits[0].delaySec, 0);
  assert.ok(hits[0].rate > 1.0 && hits[0].rate <= 1.25);
});

test('AST extractor emits non-blocking W_RAW_GRID_HELPER and W_SMALL_READABLE_FONT warnings and validates cue.burst', () => {
  const dir = makeTmpProject({
    'deck.ts': `
      import { defineDeck } from '@changeppt/core';
      import { sceneA } from './scene-a.js';
      export default defineDeck({
        id: 'warn-test',
        title: { zh: '警告测试', en: 'Warn Test' },
        scenes: [sceneA],
      });
    `,
    'scene-a.ts': `
      import * as THREE from 'three';
      import { defineScene } from '@changeppt/core';
      export const sceneA = defineScene({
        id: 'scene-a',
        title: { zh: '测试场景', en: 'Test Scene' },
        text: {
          tinyTitle: {
            kind: 'copy',
            value: { zh: '过小标题', en: 'Too Small Title' },
            style: { voice: 'display', size: 36, color: '#ffffff' },
          },
          tinyBody: {
            kind: 'copy',
            value: { zh: '过小正文', en: 'Too Small Body' },
            style: { voice: 'body', size: 18, color: '#cbd5e1' },
          },
          okMono: {
            kind: 'copy',
            value: { zh: '01 / 01', en: '01 / 01' },
            style: { voice: 'mono', size: 16, color: '#94a3b8' },
          },
        },
        beats: [{ id: 'enter', enterSec: 1.0, holdSec: 2.0 }],
        audio: [
          {
            id: 'cascade',
            kind: 'foley',
            instrument: 'domino',
            beatId: 'enter',
            gain: 0.42,
            burst: { count: 6, intervalSec: 0.09, gainDecay: 0.92, pitchSpreadCents: 35 },
          },
        ],
        mount(ctx) {
          const grid = new THREE.GridHelper(20, 20);
          ctx.root.add(grid);
          return { sample() {} };
        },
      });
    `,
  });

  try {
    const res = extractDeckAST(path.join(dir, 'deck.ts'));
    assert.equal(res.hasErrors, false, `Expected 0 errors, got: ${JSON.stringify(res.diagnostics)}`);

    const fontWarns = res.diagnostics.filter((d) => d.code === 'W_SMALL_READABLE_FONT');
    assert.equal(fontWarns.length, 2, 'Should warn on tiny display (<48) and tiny body (<24) but NOT mono');
    assert.ok(fontWarns.every((w) => w.severity === 'warning' && w.line > 0));

    const gridWarns = res.diagnostics.filter((d) => d.code === 'W_RAW_GRID_HELPER');
    assert.equal(gridWarns.length, 1, 'Should warn on new THREE.GridHelper(...)');
    assert.equal(gridWarns[0].severity, 'warning');
    assert.ok(gridWarns[0].file.endsWith('scene-a.ts') && gridWarns[0].line > 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('AST extractor rejects invalid cue.burst count or intervalSec with E_INVALID_AUDIO_CUE', () => {
  const dir = makeTmpProject({
    'deck.ts': `
      import { defineDeck, defineScene } from '@changeppt/core';
      const s = defineScene({
        id: 'bad-burst',
        title: 'Bad Burst',
        text: {
          h: { kind: 'copy', value: 'Hello', style: { voice: 'display', size: 64, color: '#fff' } },
        },
        beats: [{ id: 'b0', enterSec: 1, holdSec: 1 }],
        audio: [
          {
            id: 'bad',
            kind: 'foley',
            instrument: 'tick',
            beatId: 'b0',
            burst: { count: 99, intervalSec: -0.1 },
          },
        ],
        mount() { return { sample() {} }; },
      });
      export default defineDeck({ id: 'bad', title: 'Bad', scenes: [s] });
    `,
  });

  try {
    const res = extractDeckAST(path.join(dir, 'deck.ts'));
    assert.equal(res.hasErrors, true);
    const errs = res.diagnostics.filter((d) => d.code === 'E_INVALID_AUDIO_CUE');
    assert.ok(errs.length >= 2, `Expected count + intervalSec errors, got ${errs.length}`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('generate480pxPreviewStrip writes an exact 480px-wide valid PNG', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'changeppt-p480-'));
  try {
    const srcW = 320;
    const srcH = 180;
    const rgba = new Uint8Array(srcW * srcH * 4);
    for (let i = 0; i < rgba.length; i += 4) {
      rgba[i] = 30;
      rgba[i + 1] = 80;
      rgba[i + 2] = 160;
      rgba[i + 3] = 255;
    }
    const outPath = path.join(tmpDir, 'preview-480.png');
    const meta = generate480pxPreviewStrip({
      outPath,
      tiles: [
        { label: 'S01 intro', passed: true, width: srcW, height: srcH, rgba },
        { label: 'S02 climax', passed: true, width: srcW, height: srcH, rgba },
      ],
    });
    assert.equal(meta.width, 480);
    assert.equal(meta.tileCount, 2);
    assert.ok(fs.existsSync(outPath));

    const decoded = PNG.sync.read(fs.readFileSync(outPath));
    assert.equal(decoded.width, 480);
    assert.equal(decoded.height, meta.height);
    assert.ok(decoded.height > 450);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
