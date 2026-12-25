import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CLI_BIN = path.resolve(__dirname, '../dist/bin.js');
const REPO_ROOT = path.resolve(__dirname, '../../..');
const GALLERY_HTML = path.join(REPO_ROOT, 'examples', 'acceptance-gallery', 'dist', 'gallery.html');

function runCLI(args, cwd = REPO_ROOT) {
  return spawnSync(process.execPath, [CLI_BIN, ...args], {
    cwd,
    encoding: 'utf8',
    timeout: 90_000,
  });
}

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `changeppt-m3-${prefix}-`));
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

test('M3 Fault-Injection 1: Bad GLSL shader fails QA with exact sourceRef', () => {
  const dir = makeTempDir('bad-shader');
  try {
    writeDeck(dir, {
      'scenes/bad-shader.ts': `import * as THREE from 'three';
import { defineScene, secToTicks } from '@changeppt/core';

export default defineScene({
  id: 'bad-shader',
  title: { zh: '坏着色器测试', en: 'Bad Shader' },
  text: {
    label: { kind: 'copy', value: { zh: '着色器故障', en: 'Shader Fault' }, style: { voice: 'display', size: 54, color: '#ffffff' } },
  },
  beats: [{ id: 'b1', enterTicks: secToTicks(0.4), holdTicks: secToTicks(1.0) }],
}, (ctx) => {
  const geo = ctx.scope.track(new THREE.PlaneGeometry(4, 4));
  const mat = ctx.scope.track(new THREE.ShaderMaterial({
    vertexShader: 'void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'void main() { THIS_IS_NOT_VALID_GLSL(;;; }',
  }));
  ctx.root.add(new THREE.Mesh(geo, mat));
  const label = ctx.text('label');
  return { sample() { label.show({ x: 960, y: 500, opacity: 1 }); } };
});
`,
      'deck.ts': `import { defineDeck } from '@changeppt/core';
import badShader from './scenes/bad-shader.js';
export default defineDeck({ id: 'fi-shader', title: 'FI Shader', scenes: [badShader] });
`,
    });

    const outHtml = path.join(dir, 'dist', 'fi.html');
    const build = runCLI(['build', path.join(dir, 'deck.ts'), '--out', outHtml]);
    assert.equal(build.status, 0, build.stderr || build.stdout);

    const qa = runCLI(['qa', outHtml, '--scene', 'bad-shader', '--beat', 'b1', '--browser', 'chrome', '--gpu', 'd3d11', '--json']);
    assert.notEqual(qa.status, 0, 'QA must FAIL on invalid GLSL shader');
    const report = JSON.parse(qa.stdout);
    assert.equal(report.passed, false);
    const shaderCheck = report.checks.find((c) => c.name === 'zero_shader_errors');
    assert.ok(shaderCheck && shaderCheck.passed === false, `Expected zero_shader_errors FAIL, got ${JSON.stringify(report.checks)}`);
    assert.ok(shaderCheck.sourceRef && shaderCheck.sourceRef.includes('scenes/bad-shader.ts:'), `Expected sourceRef in bad-shader.ts, got ${shaderCheck.sourceRef}`);
  } finally {
    rmSafe(dir);
  }
});

test('M3 Fault-Injection 2: Unintentional black frame fails QA with exact sourceRef', () => {
  const dir = makeTempDir('black-frame');
  try {
    writeDeck(dir, {
      'scenes/black-oops.ts': `import * as THREE from 'three';
import { defineScene, secToTicks } from '@changeppt/core';

export default defineScene({
  id: 'black-oops',
  title: { zh: '意外黑屏', en: 'Accidental Black' },
  text: {
    hidden: { kind: 'copy', value: { zh: '隐藏', en: 'Hidden' }, style: { voice: 'body', size: 28, color: '#ffffff' } },
  },
  beats: [{ id: 'b1', enterTicks: secToTicks(0.4), holdTicks: secToTicks(1.0) }],
}, (ctx) => {
  ctx.root.background = new THREE.Color('#000000');
  const h = ctx.text('hidden');
  return { sample() { h.hide(); } };
});
`,
      'deck.ts': `import { defineDeck } from '@changeppt/core';
import blackOops from './scenes/black-oops.js';
export default defineDeck({ id: 'fi-black', title: 'FI Black', scenes: [blackOops] });
`,
    });

    // Also prove passing deck.ts directly to changeppt qa works seamlessly
    const qa = runCLI(['qa', path.join(dir, 'deck.ts'), '--scene', 'black-oops', '--beat', 'b1', '--browser', 'chrome', '--gpu', 'd3d11', '--json']);
    assert.notEqual(qa.status, 0, 'QA must FAIL on unintentional black frame');
    const report = JSON.parse(qa.stdout);
    assert.equal(report.passed, false);
    const blankCheck = report.checks.find((c) => c.name.includes('non_blank'));
    assert.ok(blankCheck && blankCheck.passed === false, `Expected non_blank FAIL, got ${JSON.stringify(report.checks)}`);
    assert.ok(blankCheck.sourceRef && blankCheck.sourceRef.includes('scenes/black-oops.ts:'), `Expected sourceRef in black-oops.ts, got ${blankCheck.sourceRef}`);
  } finally {
    rmSafe(dir);
  }
});

test('M3 Fault-Injection 3: Frozen custom transition fails midpoint check with exact sourceRef', () => {
  const dir = makeTempDir('frozen-tr');
  try {
    writeDeck(dir, {
      'scenes/frozen-a.ts': `import * as THREE from 'three';
import { defineScene, secToTicks } from '@changeppt/core';

export default defineScene({
  id: 'frozen-a',
  title: { zh: '冻结转场甲', en: 'Frozen A' },
  exit: { transition: 'broken-freeze', durationSec: 1.0 },
  text: {
    t: { kind: 'copy', value: { zh: '甲幕蓝色', en: 'Scene A Blue' }, style: { voice: 'display', size: 64, color: '#ffffff', align: 'center' } },
  },
  beats: [{ id: 'b1', enterTicks: secToTicks(0.4), holdTicks: secToTicks(1.0) }],
}, (ctx) => {
  ctx.root.background = new THREE.Color('#1a3b7a');
  const t = ctx.text('t');
  return { sample() { t.show({ x: 960, y: 500, opacity: 1 }); } };
});
`,
      'scenes/frozen-b.ts': `import * as THREE from 'three';
import { defineScene, secToTicks } from '@changeppt/core';

export default defineScene({
  id: 'frozen-b',
  title: { zh: '冻结转场乙', en: 'Frozen B' },
  text: {
    t: { kind: 'copy', value: { zh: '乙幕橙色', en: 'Scene B Orange' }, style: { voice: 'display', size: 64, color: '#fff4df', align: 'center' } },
  },
  beats: [{ id: 'b1', enterTicks: secToTicks(0.4), holdTicks: secToTicks(1.0) }],
}, (ctx) => {
  ctx.root.background = new THREE.Color('#b8521c');
  const t = ctx.text('t');
  return { sample() { t.show({ x: 960, y: 500, opacity: 1 }); } };
});
`,
      'deck.ts': `import * as THREE from 'three';
import { defineDeck } from '@changeppt/core';
import a from './scenes/frozen-a.js';
import b from './scenes/frozen-b.js';

const brokenFreeze = {
  id: 'broken-freeze',
  depthMode: 'none' as const,
  create() {
    const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const sc = new THREE.Scene();
    const geo = new THREE.PlaneGeometry(2, 2);
    const mat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    sc.add(new THREE.Mesh(geo, mat));
    return {
      render(ctx: { renderer: THREE.WebGLRenderer; target: THREE.WebGLRenderTarget; textureA: THREE.Texture }) {
        // Deliberate bug: ignore progress and textureB, permanently freeze on textureA!
        mat.map = ctx.textureA;
        mat.needsUpdate = true;
        ctx.renderer.setRenderTarget(ctx.target);
        ctx.renderer.render(sc, cam);
      },
      dispose() { geo.dispose(); mat.dispose(); },
    };
  },
};

export default defineDeck({
  id: 'fi-frozen',
  title: 'FI Frozen',
  transitions: { 'broken-freeze': brokenFreeze },
  scenes: [a, b],
});
`,
    });

    const outHtml = path.join(dir, 'dist', 'fi.html');
    const build = runCLI(['build', path.join(dir, 'deck.ts'), '--out', outHtml]);
    assert.equal(build.status, 0, build.stderr || build.stdout);

    // Targeted scene mode WITHOUT --beat checks exit transition too
    const qa = runCLI(['qa', outHtml, '--scene', 'frozen-a', '--browser', 'chrome', '--gpu', 'd3d11', '--json']);
    assert.notEqual(qa.status, 0, 'QA must FAIL on frozen transition');
    const report = JSON.parse(qa.stdout);
    const trCheck = report.checks.find((c) => c.name.includes('broken-freeze'));
    assert.ok(trCheck && trCheck.passed === false, `Expected broken-freeze FAIL, got ${JSON.stringify(report.checks)}`);
    assert.ok(trCheck.sourceRef && trCheck.sourceRef.includes('scenes/frozen-a.ts:'), `Expected sourceRef in frozen-a.ts, got ${trCheck.sourceRef}`);
  } finally {
    rmSafe(dir);
  }
});

test('M3 Fault-Injection 4: Text overflow/viewport clip fails QA with exact sourceRef', () => {
  const dir = makeTempDir('text-overflow');
  try {
    writeDeck(dir, {
      'scenes/overflow.ts': `import * as THREE from 'three';
import { defineScene, secToTicks } from '@changeppt/core';

export default defineScene({
  id: 'overflow-scene',
  title: { zh: '文字越界测试', en: 'Text Overflow' },
  text: {
    huge: {
      kind: 'copy',
      value: { zh: '这是一段故意超出右侧屏幕边界非常非常长的测试标题文字内容！', en: 'This headline intentionally overflows way past the right edge of the viewport!' },
      style: { voice: 'display', size: 88, color: '#ffffff', align: 'left', maxWidth: 1600 },
    },
  },
  beats: [{ id: 'b1', enterTicks: secToTicks(0.4), holdTicks: secToTicks(1.0) }],
}, (ctx) => {
  ctx.root.background = new THREE.Color('#10203a');
  const huge = ctx.text('huge');
  return { sample() { huge.show({ x: 1680, y: 400, opacity: 1 }); } };
});
`,
      'deck.ts': `import { defineDeck } from '@changeppt/core';
import ov from './scenes/overflow.js';
export default defineDeck({ id: 'fi-overflow', title: 'FI Overflow', scenes: [ov] });
`,
    });

    const outHtml = path.join(dir, 'dist', 'fi.html');
    const build = runCLI(['build', path.join(dir, 'deck.ts'), '--out', outHtml]);
    assert.equal(build.status, 0, build.stderr || build.stdout);

    const qa = runCLI(['qa', outHtml, '--scene', 'overflow-scene', '--beat', 'b1', '--browser', 'chrome', '--gpu', 'd3d11', '--json']);
    assert.notEqual(qa.status, 0, 'QA must FAIL on text overflow/clip');
    const report = JSON.parse(qa.stdout);
    const txtCheck = report.checks.find((c) => c.name === 'text_no_overflow_or_clip');
    assert.ok(txtCheck && txtCheck.passed === false, `Expected text_no_overflow_or_clip FAIL, got ${JSON.stringify(report.checks)}`);
    assert.ok(txtCheck.sourceRef && txtCheck.sourceRef.includes('scenes/overflow.ts:'), `Expected sourceRef in overflow.ts, got ${txtCheck.sourceRef}`);
  } finally {
    rmSafe(dir);
  }
});

test('M3 Offline Audio QA passes on acceptance-gallery (allFinite, peak<=0.99, activeRMS>-60, silenceRMS<-70)', () => {
  assert.ok(fs.existsSync(GALLERY_HTML), `Gallery HTML missing at ${GALLERY_HTML}`);
  const qa = runCLI(['qa', GALLERY_HTML, '--full', '--browser', 'chrome', '--gpu', 'd3d11', '--json']);
  assert.equal(qa.status, 0, `Full gallery QA failed:\n${qa.stdout}\n${qa.stderr}`);
  const report = JSON.parse(qa.stdout);
  assert.equal(report.passed, true);
  assert.ok(report.audioQA, 'Expected audioQA report');
  assert.equal(report.audioQA.passed, true);
  assert.equal(report.audioQA.allFinite, true);
  assert.ok(report.audioQA.peak <= 0.99, `Peak exceeded 0.99: ${report.audioQA.peak}`);
  assert.ok(report.audioQA.activeRmsDbfs > -60, `Active RMS too quiet: ${report.audioQA.activeRmsDbfs}`);
  assert.ok(report.audioQA.silenceRmsDbfs < -70, `Silence RMS too noisy: ${report.audioQA.silenceRmsDbfs}`);
  assert.ok(report.audioQA.cueCount > 10, `Expected >10 declarative cues, got ${report.audioQA.cueCount}`);
  assert.ok(report.audioQA.families.foley > 0 && report.audioQA.families.synth > 0 && report.audioQA.families.bed > 0);
  assert.equal(report.audioQA.irReady.hall, true);
  assert.equal(report.audioQA.irReady.room, true);
});

test('M3 Targeted fast QA (--scene --beat) warm benchmark achieves p95 < 5000 ms', () => {
  assert.ok(fs.existsSync(GALLERY_HTML), `Gallery HTML missing at ${GALLERY_HTML}`);
  // 1 cold warmup run (browser executable & disk cache warmup)
  const warm = runCLI(['qa', GALLERY_HTML, '--scene', 'tower', '--beat', 'climb', '--browser', 'chrome', '--gpu', 'd3d11', '--json']);
  assert.equal(warm.status, 0, warm.stderr || warm.stdout);

  const times = [];
  for (let i = 0; i < 5; i++) {
    const t0 = performance.now();
    const res = runCLI(['qa', GALLERY_HTML, '--scene', 'tower', '--beat', 'climb', '--browser', 'chrome', '--gpu', 'd3d11', '--json']);
    const dt = Math.round(performance.now() - t0);
    assert.equal(res.status, 0, `Run ${i + 1} failed: ${res.stderr || res.stdout}`);
    const parsed = JSON.parse(res.stdout);
    assert.equal(parsed.passed, true);
    times.push(dt);
  }
  const sorted = [...times].sort((a, b) => a - b);
  const p95 = sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1)];
  console.log(`[M3 Targeted QA Benchmark] runs=${JSON.stringify(times)} ms, p95=${p95} ms`);
  assert.ok(p95 < 5000, `Expected warm targeted QA p95 < 5000 ms, got ${p95} ms (runs=${JSON.stringify(times)})`);
});
