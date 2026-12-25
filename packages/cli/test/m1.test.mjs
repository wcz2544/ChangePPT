import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import {
  extractDeckAST,
  NO_LINE_START,
  NO_LINE_END,
  breakLinesKinsokuEm,
  buildOpticalSegments,
  startDevServer,
  compileDeckBundle,
} from '../dist/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CLI_BIN = path.resolve(__dirname, '../dist/bin.js');
const REPO_ROOT = path.resolve(__dirname, '../../..');
const GALLERY_DECK = path.join(REPO_ROOT, 'examples', 'acceptance-gallery', 'deck.ts');

function runCLI(args, cwd = REPO_ROOT) {
  return spawnSync(process.execPath, [CLI_BIN, ...args], {
    cwd,
    encoding: 'utf8',
    timeout: 60_000,
  });
}

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `changeppt-m1-${prefix}-`));
}

function rmSafe(dir) {
  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch {
    // best-effort cleanup
  }
}

function httpGetText(url) {
  return new Promise((resolve, reject) => {
    const req = http.get(url, (res) => {
      let data = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: data }));
    });
    req.on('error', reject);
  });
}

function openSSE(url) {
  const events = [];
  const waiters = [];
  let closed = false;
  let req;
  let resRef;

  const ready = new Promise((resolve, reject) => {
    req = http.get(url, (res) => {
      resRef = res;
      res.setEncoding('utf8');
      let buf = '';
      res.on('data', (chunk) => {
        buf += chunk;
        let idx;
        while ((idx = buf.indexOf('\n\n')) !== -1) {
          const raw = buf.slice(0, idx);
          buf = buf.slice(idx + 2);
          for (const line of raw.split('\n')) {
            if (line.startsWith('data:')) {
              try {
                const parsed = JSON.parse(line.slice(5).trim());
                events.push(parsed);
                for (let i = waiters.length - 1; i >= 0; i--) {
                  const w = waiters[i];
                  if (w.pred(parsed)) {
                    clearTimeout(w.timer);
                    waiters.splice(i, 1);
                    w.resolve(parsed);
                  }
                }
              } catch {
                // ignore malformed SSE line
              }
            }
          }
        }
      });
      resolve();
    });
    req.on('error', (err) => {
      if (!closed) reject(err);
    });
  });

  return {
    ready,
    events,
    waitFor(pred, timeoutMs = 15_000) {
      const hit = events.find(pred);
      if (hit) return Promise.resolve(hit);
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          reject(new Error(`Timed out waiting for SSE event after ${timeoutMs}ms (got: ${JSON.stringify(events)})`));
        }, timeoutMs);
        waiters.push({ pred, resolve, timer });
      });
    },
    close() {
      closed = true;
      try { resRef?.destroy(); } catch {}
      try { req?.destroy(); } catch {}
    },
  };
}

test('1. AST non-execution proof + const folding + barrel re-export', () => {
  const dir = makeTempDir('ast-noexec');
  try {
    fs.mkdirSync(path.join(dir, 'scenes'), { recursive: true });

    fs.writeFileSync(
      path.join(dir, 'scenes', 'constants.ts'),
      `export const TAGLINE = { zh: '静态常量折叠', en: 'Static const folding' };\nexport const PREFIX = '第';\n`,
      'utf8',
    );
    fs.writeFileSync(
      path.join(dir, 'scenes', 'boom.ts'),
      `import { defineScene, secToTicks } from '@changeppt/core';
import { TAGLINE, PREFIX } from './constants.js';

throw new Error("MUST_NOT_EXECUTE_IN_NODE");

const LOCAL_UNIT = '倍';
const LABEL = \`\${PREFIX}一章\`;

export default defineScene(
  {
    id: 'noexec-scene',
    title: { zh: '安全提取测试', en: 'Safe AST Test' },
    exit: { transition: 'tear', durationSec: 1.2 },
    text: {
      headline: {
        kind: 'copy',
        value: TAGLINE,
        style: { voice: 'display', size: 72, color: '#ffffff' },
      },
      chapter: {
        kind: 'variants',
        values: {
          a: { zh: LABEL, en: 'Chapter One' },
          b: { zh: '终章', en: 'Finale' },
        },
        style: { voice: 'body', size: 32, color: '#cccccc' },
      },
      ratio: {
        kind: 'counter',
        format: { prefix: '', suffix: LOCAL_UNIT, decimals: 1, extraChars: '≈~' },
        style: { voice: 'mono', size: 48, color: '#7aa2ff' },
      },
    },
    beats: [
      {
        id: 'b1',
        enterTicks: secToTicks(0.5),
        holdTicks: secToTicks(2.0),
        page: '∞',
        notes: { zh: '备注文字。', en: 'Speaker note.' },
      },
    ],
  },
  () => ({ sample() {} }),
);
`,
      'utf8',
    );
    // Barrel re-export file
    fs.writeFileSync(
      path.join(dir, 'scenes', 'index.ts'),
      `export { default as boomScene } from './boom.js';\n`,
      'utf8',
    );
    fs.writeFileSync(
      path.join(dir, 'deck.ts'),
      `import { defineDeck } from '@changeppt/core';
import { boomScene } from './scenes/index.js';

throw new Error("DECK_MUST_NOT_EXECUTE_IN_NODE");

export default defineDeck({
  id: 'noexec-deck',
  title: { zh: 'AST 测试', en: 'AST Test' },
  scenes: [boomScene],
});
`,
      'utf8',
    );

    const ast = extractDeckAST(path.join(dir, 'deck.ts'));
    assert.equal(ast.hasErrors, false, `Unexpected diagnostics: ${JSON.stringify(ast.diagnostics)}`);
    assert.equal(ast.deck?.scenes.length, 1);
    const sc = ast.deck.scenes[0];
    assert.equal(sc.id, 'noexec-scene');
    assert.equal(sc.text.headline.kind, 'copy');
    assert.equal(sc.text.headline.value.zh, '静态常量折叠');
    assert.equal(sc.text.chapter.values.a.zh, '第一章');
    assert.equal(sc.beats[0].enterTicks, 24000);
    // Verify closed glyph sets include copy, variants, counter base + extraChars, page, notes
    assert.ok(ast.voiceGlyphs.display.includes('折'), 'display missing copy char');
    assert.ok(ast.voiceGlyphs.body.includes('章'), 'body missing variant char');
    assert.ok(ast.voiceGlyphs.body.includes('备'), 'body missing notes char');
    for (const ch of ['0', '9', '-', '+', '.', ',', '%', '×', '^', '∞', '≈', '~', '倍']) {
      assert.ok(ast.voiceGlyphs.mono.includes(ch), `mono missing counter/page char: ${ch}`);
    }

    // CLI check must also pass exit code 0 without executing top-level throws
    const res = runCLI(['check', path.join(dir, 'deck.ts'), '--json']);
    assert.equal(res.status, 0, `changeppt check failed: ${res.stdout}\n${res.stderr}`);
    const parsed = JSON.parse(res.stdout);
    assert.equal(parsed.ok, true);
    assert.equal(parsed.sceneCount, 1);
  } finally {
    rmSafe(dir);
  }
});

test('2. Exact file:line:col diagnostics for dynamic expr, duplicate scene/beat/text IDs & invalid transition', () => {
  const dir = makeTempDir('ast-errors');
  try {
    const writeCheckDeck = (name, sceneCode, deckScenesExpr = '[sc]') => {
      const sub = path.join(dir, name);
      fs.mkdirSync(sub, { recursive: true });
      const sceneFile = path.join(sub, 'scene.ts');
      const deckFile = path.join(sub, 'deck.ts');
      fs.writeFileSync(sceneFile, sceneCode, 'utf8');
      fs.writeFileSync(
        deckFile,
        `import { defineDeck } from '@changeppt/core';\nimport sc from './scene.js';\nexport default defineDeck({ id: '${name}', title: 'T', scenes: ${deckScenesExpr} });\n`,
        'utf8',
      );
      return { deckFile, sceneFile };
    };

    // (a) Dynamic runtime text expression (function call + template hole)
    const dyn = writeCheckDeck(
      'dyn-expr',
      `import { defineScene } from '@changeppt/core';
function makeText() { return 'hi'; }
export default defineScene({
  id: 's1',
  title: 'T',
  text: {
    bad: {
      kind: 'copy',
      value: { zh: makeText(), en: \`x-\${Math.random()}\` },
      style: { voice: 'body', size: 24, color: '#fff' },
    },
  },
  beats: [{ id: 'b1', enterTicks: 1000, holdTicks: 1000 }],
}, () => ({ sample() {} }));
`,
    );
    const dynRes = runCLI(['check', dyn.deckFile, '--json']);
    assert.notEqual(dynRes.status, 0);
    const dynJson = JSON.parse(dynRes.stdout);
    const dynErrs = dynJson.diagnostics.filter((d) => d.code === 'E_DYNAMIC_EXPR');
    assert.ok(dynErrs.length >= 2, `Expected >=2 dynamic expr errors, got ${JSON.stringify(dynJson.diagnostics)}`);
    assert.equal(dynErrs[0].line, 9);
    assert.equal(dynErrs[0].col, 20);
    assert.equal(dynErrs[1].line, 9);
    assert.ok(dynErrs[1].col > 30);

    // (b) Duplicate scene ID
    const dupScene = writeCheckDeck(
      'dup-scene',
      `import { defineScene } from '@changeppt/core';
export default defineScene({
  id: 'same-id',
  title: 'T',
  text: { a: { kind: 'copy', value: 'ok', style: { voice: 'body', size: 24, color: '#fff' } } },
  beats: [{ id: 'b1', enterTicks: 1000, holdTicks: 1000 }],
}, () => ({ sample() {} }));
`,
      '[sc, sc]',
    );
    const dsRes = runCLI(['check', dupScene.deckFile, '--json']);
    assert.notEqual(dsRes.status, 0);
    const dsErr = JSON.parse(dsRes.stdout).diagnostics.find((d) => d.code === 'E_DUPLICATE_SCENE_ID');
    assert.ok(dsErr, 'Expected E_DUPLICATE_SCENE_ID');
    assert.equal(dsErr.line, 3);
    assert.equal(path.basename(dsErr.file), 'deck.ts');

    // (c) Duplicate beat ID
    const dupBeat = writeCheckDeck(
      'dup-beat',
      `import { defineScene } from '@changeppt/core';
export default defineScene({
  id: 's1',
  title: 'T',
  text: { a: { kind: 'copy', value: 'ok', style: { voice: 'body', size: 24, color: '#fff' } } },
  beats: [
    { id: 'dup', enterTicks: 1000, holdTicks: 1000 },
    { id: 'dup', enterTicks: 1000, holdTicks: 1000 },
  ],
}, () => ({ sample() {} }));
`,
    );
    const dbRes = runCLI(['check', dupBeat.deckFile, '--json']);
    assert.notEqual(dbRes.status, 0);
    const dbErr = JSON.parse(dbRes.stdout).diagnostics.find((d) => d.code === 'E_DUPLICATE_BEAT_ID');
    assert.ok(dbErr, 'Expected E_DUPLICATE_BEAT_ID');
    assert.equal(dbErr.line, 8);
    assert.equal(dbErr.col, 7);

    // (d) Duplicate text key
    const dupText = writeCheckDeck(
      'dup-text',
      `import { defineScene } from '@changeppt/core';
export default defineScene({
  id: 's1',
  title: 'T',
  text: {
    title: { kind: 'copy', value: 'one', style: { voice: 'display', size: 48, color: '#fff' } },
    title: { kind: 'copy', value: 'two', style: { voice: 'display', size: 48, color: '#fff' } },
  },
  beats: [{ id: 'b1', enterTicks: 1000, holdTicks: 1000 }],
}, () => ({ sample() {} }));
`,
    );
    const dtRes = runCLI(['check', dupText.deckFile, '--json']);
    assert.notEqual(dtRes.status, 0);
    const dtErr = JSON.parse(dtRes.stdout).diagnostics.find((d) => d.code === 'E_DUPLICATE_TEXT_KEY');
    assert.ok(dtErr, 'Expected E_DUPLICATE_TEXT_KEY');
    assert.equal(dtErr.line, 7);
    assert.equal(dtErr.col, 5);

    // (e) Invalid transition ID
    const badTr = writeCheckDeck(
      'bad-tr',
      `import { defineScene } from '@changeppt/core';
export default defineScene({
  id: 's1',
  title: 'T',
  exit: { transition: 'nonexistent-wipe', durationSec: 1.0 },
  text: { a: { kind: 'copy', value: 'ok', style: { voice: 'body', size: 24, color: '#fff' } } },
  beats: [{ id: 'b1', enterTicks: 1000, holdTicks: 1000 }],
}, () => ({ sample() {} }));
`,
    );
    const btRes = runCLI(['check', badTr.deckFile, '--json']);
    assert.notEqual(btRes.status, 0);
    const btErr = JSON.parse(btRes.stdout).diagnostics.find((d) => d.code === 'E_INVALID_TRANSITION');
    assert.ok(btErr, 'Expected E_INVALID_TRANSITION');
    assert.equal(btErr.line, 5);
  } finally {
    rmSafe(dir);
  }
});

test('3. Byte-identical reproducibility & 4. font subsetting budget + HarfBuzz metrics', async () => {
  const dir = makeTempDir('repro');
  try {
    const outA = path.join(dir, 'build-a.html');
    const outB = path.join(dir, 'build-b.html');

    const r1 = runCLI(['build', GALLERY_DECK, '--out', outA, '--json']);
    assert.equal(r1.status, 0, `Build A failed: ${r1.stdout}\n${r1.stderr}`);
    const r2 = runCLI(['build', GALLERY_DECK, '--out', outB, '--json']);
    assert.equal(r2.status, 0, `Build B failed: ${r2.stdout}\n${r2.stderr}`);

    const bufA = fs.readFileSync(outA);
    const bufB = fs.readFileSync(outB);
    const hashA = crypto.createHash('sha256').update(bufA).digest('hex');
    const hashB = crypto.createHash('sha256').update(bufB).digest('hex');

    assert.equal(bufA.byteLength, bufB.byteLength, 'Byte lengths must match identically');
    assert.equal(hashA, hashB, 'SHA-256 hashes of two clean builds must match identically');

    const j1 = JSON.parse(r1.stdout);
    assert.equal(j1.sha256, hashA);
    assert.equal(j1.budget.overCeiling, false);
    assert.ok(j1.budget.totalBytes < j1.budget.targetBytes, 'Gallery bundle must stay under 2.2 MiB target');
    assert.ok(j1.budget.fontRawBytes.display <= 250 * 1024, `Display CJK WOFF2 too large: ${j1.budget.fontRawBytes.display}`);
    assert.ok(j1.budget.fontRawBytes.body <= 250 * 1024, `Body CJK WOFF2 too large: ${j1.budget.fontRawBytes.body}`);
    assert.ok(j1.budget.fontRawBytes.mono <= 60 * 1024, `Mono WOFF2 too large: ${j1.budget.fontRawBytes.mono}`);
    assert.ok(j1.layoutCount > 0, 'Expected baked HarfBuzz text layouts');

    // Verify no OS absolute path leaks in built HTML
    const html = bufA.toString('utf8');
    assert.equal(html.includes('D:\\\\AA_Mine'), false, 'HTML must not leak absolute Windows paths');
    assert.equal(html.includes('D:/AA_Mine'), false, 'HTML must not leak absolute POSIX paths');
    assert.ok(html.includes('http-equiv="Content-Security-Policy"'), 'Strict CSP meta required');

    // Verify real HarfBuzz font metrics are embedded inside the minified manifest
    const compiled = await compileDeckBundle({ deckPath: GALLERY_DECK });
    assert.ok(/unitsPerEm:\d+/.test(compiled.html), 'Expected HarfBuzz unitsPerEm in baked manifest');
    assert.ok(/ascenderEm:/.test(compiled.html), 'Expected HarfBuzz ascenderEm in baked manifest');
    assert.ok(/kinsokuApplied:(!0|true)/.test(compiled.html), 'Expected kinsoku flag in baked manifest');
  } finally {
    rmSafe(dir);
  }
});

test('5. UAX #14 + strict zh-CN kinsoku & optical CJK-Latin spacing layout', () => {
  const sample = '当我们在ChangePPT中测试中文排版，以及《规范》和（48,000Hz）的断行！还有“引用”和¥100。';
  for (const maxEm of [6, 7, 8, 9, 10, 11, 12]) {
    const lines = breakLinesKinsokuEm(sample, { maxWidthEm: maxEm, cjkLatinSpacing: true });
    assert.ok(lines.length >= 2);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const chars = Array.from(line);
      const first = chars[0];
      const last = chars[chars.length - 1];
      if (i > 0) {
        assert.equal(
          NO_LINE_START.has(first),
          false,
          `Line ${i} illegally starts with "${first}" at maxEm=${maxEm}: ${JSON.stringify(lines)}`,
        );
      }
      if (i < lines.length - 1) {
        assert.equal(
          NO_LINE_END.has(last),
          false,
          `Line ${i} illegally ends with "${last}" at maxEm=${maxEm}: ${JSON.stringify(lines)}`,
        );
      }
    }
  }

  // Optical CJK-Latin spacing segments
  const opt = buildOpticalSegments('使用ChangePPT构建48Hz演示，效果好。');
  assert.ok(opt.segments.length >= 4, `Expected mixed-script segments, got ${JSON.stringify(opt.segments)}`);
  assert.equal(opt.segments[0].text, '使用');
  assert.equal(opt.segments[1].text, 'ChangePPT');
  assert.ok(opt.segments[1].gapBeforeEm > 0, 'Expected optical gap before Latin run');
  assert.equal(opt.segments[2].text, '构建');
  assert.ok(opt.segments[2].gapBeforeEm > 0, 'Expected optical gap after Latin run');
  // No extra optical gap adjacent to fullwidth punctuation
  const noGap = buildOpticalSegments('你好，ChangePPT。');
  assert.equal(noGap.segments.length, 1, 'Should not insert optical gap next to fullwidth CJK punctuation');
});

test('6. changeppt init scaffolds runnable bilingual project that passes check & build', () => {
  const dir = makeTempDir('init');
  try {
    const initRes = runCLI(['init', dir]);
    assert.equal(initRes.status, 0, `init failed: ${initRes.stdout}\n${initRes.stderr}`);
    for (const f of ['package.json', 'tsconfig.json', 'deck.ts', 'scenes/opening.ts', 'README.md']) {
      assert.ok(fs.existsSync(path.join(dir, f)), `Missing scaffolded file: ${f}`);
    }

    const deckPath = path.join(dir, 'deck.ts');
    const outHtml = path.join(dir, 'dist', 'index.html');

    const checkRes = runCLI(['check', deckPath]);
    assert.equal(checkRes.status, 0, `check failed on init deck: ${checkRes.stdout}\n${checkRes.stderr}`);

    const buildRes = runCLI(['build', deckPath, '--out', outHtml]);
    assert.equal(buildRes.status, 0, `build failed on init deck: ${buildRes.stdout}\n${buildRes.stderr}`);
    assert.ok(fs.existsSync(outHtml), 'Built HTML missing');
    const html = fs.readFileSync(outHtml, 'utf8');
    assert.ok(html.includes('Content-Security-Policy'));
    assert.ok(html.includes('ChangePPT-Display'));
    assert.ok(html.includes('ChangePPT-Body'));
    assert.ok(html.includes('ChangePPT-Mono'));
  } finally {
    rmSafe(dir);
  }
});

test('7. changeppt dev live-reload reflects edits to both copy and 3D mount(ctx)', async () => {
  const dir = makeTempDir('dev');
  let server;
  let sse;
  try {
    const initRes = runCLI(['init', dir]);
    assert.equal(initRes.status, 0);

    const deckPath = path.join(dir, 'deck.ts');
    const scenePath = path.join(dir, 'scenes', 'opening.ts');

    server = await startDevServer({ deckPath, port: 0, silent: true });
    assert.ok(server.port > 0);

    const initialResp = await httpGetText(`${server.url}/`);
    assert.equal(initialResp.status, 200);
    assert.ok(initialResp.body.includes('/events'), 'Dev HTML must include SSE client');
    assert.ok(initialResp.body.includes('欢迎来到三维演示时代。'));

    sse = openSSE(`${server.url}/events`);
    await sse.ready;
    await sse.waitFor((ev) => ev.type === 'connected');

    // Edit 1: copy string
    const origScene = fs.readFileSync(scenePath, 'utf8');
    const updatedCopy = origScene.replace('欢迎来到三维演示时代。', '实时热更新文案已生效！');
    assert.notEqual(updatedCopy, origScene);
    fs.writeFileSync(scenePath, updatedCopy, 'utf8');

    const ev1 = await sse.waitFor((ev) => ev.type === 'reload' && ev.buildId >= 2);
    assert.equal(ev1.type, 'reload');
    const afterCopy = await httpGetText(`${server.url}/`);
    assert.ok(afterCopy.body.includes('实时热更新文案已生效！'), 'Rebuilt HTML should contain updated copy');

    // Edit 2: 3D mount(ctx) parameter
    const updated3D = updatedCopy.replace(/camera\.position\.set\([^)]+\);/, 'camera.position.set(0, 1.75, 9.5);');
    assert.notEqual(updated3D, updatedCopy);
    fs.writeFileSync(scenePath, updated3D, 'utf8');

    const ev2 = await sse.waitFor((ev) => ev.type === 'reload' && ev.buildId > ev1.buildId);
    assert.equal(ev2.type, 'reload');
    const after3D = await httpGetText(`${server.url}/`);
    assert.ok(after3D.body.includes('9.5'), 'Rebuilt HTML should contain updated 3D mount camera z=9.5');

    // Edit 3: syntax/AST error pushes error overlay event cleanly
    const broken = updated3D.replace("'实时热更新文案已生效！'", 'undefinedVar()');
    fs.writeFileSync(scenePath, broken, 'utf8');
    const evErr = await sse.waitFor((ev) => ev.type === 'error' && ev.buildId > ev2.buildId);
    assert.ok(evErr.message.includes('E_DYNAMIC_EXPR'), `Expected E_DYNAMIC_EXPR in overlay: ${evErr.message}`);
    const errPage = await httpGetText(`${server.url}/`);
    assert.ok(errPage.body.includes('Compile Error'));
  } finally {
    sse?.close();
    if (server) await server.close();
    rmSafe(dir);
  }
});
