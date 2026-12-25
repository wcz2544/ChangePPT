import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export interface InitCommandArgs {
  targetDir: string;
  force?: boolean;
}

export interface InitCommandResult {
  dir: string;
  filesCreated: string[];
}

function resolveEngineRoot(): string {
  // Walk upward from packages/cli/dist/commands/init.js -> monorepo root
  let dir = path.dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 6; i++) {
    const cliBin = path.join(dir, 'packages', 'cli', 'dist', 'bin.js');
    const corePkg = path.join(dir, 'packages', 'core', 'package.json');
    if (fs.existsSync(cliBin) && fs.existsSync(corePkg)) {
      return dir;
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  const envHome = process.env['CHANGEPPT_HOME'];
  if (envHome && fs.existsSync(path.join(envHome, 'packages', 'cli', 'dist', 'bin.js'))) {
    return path.resolve(envHome);
  }
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
}

function toPosix(p: string): string {
  return p.replace(/\\/g, '/');
}

export async function runInitCommand(args: InitCommandArgs): Promise<InitCommandResult> {
  const targetDir = path.resolve(args.targetDir);
  const deckName = path.basename(targetDir).toLowerCase().replace(/[^a-z0-9-_]+/g, '-').replace(/^-+|-+$/g, '') || 'my-deck';
  const engineRoot = resolveEngineRoot();
  const cliBinPosix = toPosix(path.join(engineRoot, 'packages', 'cli', 'dist', 'bin.js'));
  const coreDirPosix = toPosix(path.join(engineRoot, 'packages', 'core'));
  const cliDirPosix = toPosix(path.join(engineRoot, 'packages', 'cli'));
  const threeTypesPosix = toPosix(path.join(engineRoot, 'node_modules', '@types', 'three'));
  const threeRootPosix = toPosix(path.join(engineRoot, 'node_modules', 'three'));

  const files: Record<string, string> = {
    'package.json': `${JSON.stringify(
      {
        name: deckName,
        version: '0.1.0',
        private: true,
        type: 'module',
        scripts: {
          dev: `node "${cliBinPosix}" dev deck.ts`,
          check: `node "${cliBinPosix}" check deck.ts`,
          build: `node "${cliBinPosix}" build deck.ts --out dist/index.html`,
          qa: `node "${cliBinPosix}" qa dist/index.html`,
        },
        dependencies: {
          '@changeppt/core': `file:${coreDirPosix}`,
          three: '^0.172.0',
        },
        devDependencies: {
          '@changeppt/cli': `file:${cliDirPosix}`,
          '@types/three': '^0.172.0',
          typescript: '^5.7.3',
        },
      },
      null,
      2,
    )}\n`,
    'tsconfig.json': `${JSON.stringify(
      {
        compilerOptions: {
          target: 'ES2022',
          module: 'NodeNext',
          moduleResolution: 'NodeNext',
          strict: true,
          skipLibCheck: true,
          noEmit: true,
          lib: ['ES2022', 'DOM', 'DOM.Iterable'],
          baseUrl: '.',
          paths: {
            '@changeppt/core': [`${coreDirPosix}/dist/index.d.ts`],
            '@changeppt/core/lookdev': [`${coreDirPosix}/dist/lookdev/index.d.ts`],
            '@changeppt/core/lookdev/*': [`${coreDirPosix}/dist/lookdev/*.d.ts`],
            '@changeppt/core/transitions/*': [`${coreDirPosix}/dist/transitions/*.d.ts`],
            '@changeppt/core/primitives/*': [`${coreDirPosix}/dist/primitives/*.d.ts`],
            '@changeppt/core/*': [`${coreDirPosix}/dist/*.d.ts`],
            three: [`${threeTypesPosix}/index.d.ts`, `${threeRootPosix}`],
          },
          typeRoots: [toPosix(path.join(engineRoot, 'node_modules', '@types'))],
        },
        include: ['deck.ts', 'scenes/**/*.ts'],
      },
      null,
      2,
    )}\n`,
    'deck.ts': `import { defineDeck } from '@changeppt/core';
import { foldTransition } from '@changeppt/core/transitions/fold';
import opening from './scenes/opening.js';

export default defineDeck({
  id: '${deckName}',
  title: {
    zh: '新的 3D 演示文稿',
    en: 'New 3D Presentation',
  },
  defaultLocale: 'zh',
  locales: ['zh', 'en'],
  quality: 'balanced',
  transitions: {
    fold: foldTransition,
  },
  scenes: [opening],
});
`,
    'scenes/opening.ts': `import * as THREE from 'three';
import {
  createAtmosphericSky,
  createCinemaMaterial,
  createPhysicalGround,
  defineScene,
  secToTicks,
} from '@changeppt/core';

const ACCENT_COLOR = '#9bbde8';

function easeOutCubic(t: number): number {
  const k = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - k, 3);
}

export default defineScene(
  {
    id: 'opening',
    title: { zh: '开场', en: 'Opening' },
    environment: 'studio',
    environmentIntensity: 1.15,
    hud: { theme: 'dark', font: 'mono' },
    text: {
      eyebrow: {
        kind: 'copy',
        value: { zh: 'CHANGEPPT · 离线 3D 演示', en: 'CHANGEPPT · OFFLINE 3D DECK' },
        style: { voice: 'body', size: 22, color: '#9ec5ff', align: 'left', weight: 500, maxWidth: 900 },
        animate: 'run',
      },
      headline: {
        kind: 'copy',
        value: { zh: '欢迎来到三维演示时代。', en: 'Welcome to 3D presentations.' },
        style: { voice: 'display', size: 78, color: '#f7f9ff', align: 'left', weight: 700, lineHeight: 1.2, maxWidth: 960 },
        animate: 'run',
      },
      subtitle: {
        kind: 'copy',
        value: {
          zh: '单文件离线交付，支持严格中文避头尾排版与实时光影。',
          en: 'Single-file offline delivery with CJK kinsoku layout and live WebGL 2 lighting.',
        },
        style: { voice: 'body', size: 30, color: '#c4d0e8', align: 'left', weight: 400, lineHeight: 1.5, maxWidth: 780 },
        animate: 'run',
      },
      status: {
        kind: 'variants',
        values: {
          ready: { zh: '就绪', en: 'Ready' },
          live: { zh: '运行中', en: 'Live' },
        },
        style: { voice: 'body', size: 20, color: ACCENT_COLOR, align: 'left', maxWidth: 320 },
      },
      fps: {
        kind: 'counter',
        format: { prefix: '', suffix: ' fps', decimals: 0, grouping: false },
        style: { voice: 'mono', size: 42, color: '#ffd399', align: 'left', maxWidth: 320 },
      },
    },
    beats: [
      {
        id: 'enter',
        enterTicks: secToTicks(0.9),
        holdTicks: secToTicks(4.0),
        page: '1',
        notes: {
          zh: '这是由 changeppt init 生成的双语演示模板。尝试修改文案或下方 3D 几何参数，然后运行 changeppt dev 实时预览。',
          en: 'Starter bilingual deck generated by changeppt init. Try editing copy or the 3D mesh below and run changeppt dev for live reload.',
        },
      },
    ],
  },
  (ctx) => {
    const { root, camera, scope } = ctx;
    camera.position.set(0, 0.75, 7.4);
    camera.lookAt(1.2, 0.1, 0);

    const sky = createAtmosphericSky(scope, { preset: 'studio-dark', cloudStrength: 0.14 });
    root.add(sky.mesh);
    root.fog = new THREE.FogExp2(sky.fogColor, 0.022);

    const ground = createPhysicalGround(scope, {
      y: -1.85,
      preset: 'concrete',
      color: '#161b24',
      hairlineOpacity: 0.08,
    });
    root.add(ground.group);

    const key = new THREE.DirectionalLight('#fff1dc', 2.4);
    key.position.set(-4, 6, 6);
    const rim = new THREE.DirectionalLight('#8eb8f0', 1.8);
    rim.position.set(6, 2.5, -4);
    const hemi = new THREE.HemisphereLight('#a6c0e8', '#141822', 0.65);
    root.add(hemi, key, rim);

    const meshGeo = scope.track(new THREE.TorusKnotGeometry(1.15, 0.32, 160, 32));
    const meshMat = createCinemaMaterial(scope, 'brushed-metal', {
      color: '#b8c6d8',
      roughness: 0.34,
      metalness: 0.88,
      envMapIntensity: 1.35,
    });
    const hero = new THREE.Mesh(meshGeo, meshMat);
    hero.position.set(3.2, 0.05, 0.0);
    root.add(hero);

    const eyebrow = ctx.text('eyebrow');
    const headline = ctx.text('headline');
    const subtitle = ctx.text('subtitle');
    const status = ctx.text('status');
    const fps = ctx.text('fps');

    return {
      sample(frame) {
        const enter = easeOutCubic(frame.beatProgress);
        const t = frame.sceneTimeSec;

        hero.rotation.y = t * 0.42;
        hero.rotation.x = Math.sin(t * 0.3) * 0.25;

        const lift = (1 - enter) * 24;
        eyebrow.show({ x: 120, y: 240 + lift * 0.5, opacity: enter * 0.9 });
        headline.show({ x: 120, y: 300 + lift, opacity: enter, glow: 0.12 });
        subtitle.show({ x: 120, y: 470 + lift, opacity: enter * 0.88 });
        status.variant(enter > 0.95 ? 'live' : 'ready', { x: 120, y: 720, opacity: enter });
        fps.counter(60, { x: 120, y: 758, opacity: enter });
      },
    };
  },
);
`,
    'README.md': `# ${deckName}

A bilingual offline 3D presentation scaffolded with **ChangePPT**.

## Commands

\`\`\`bash
changeppt check deck.ts
changeppt dev deck.ts
changeppt build deck.ts --out dist/index.html
changeppt qa dist/index.html
\`\`\`
`,
  };

  if (fs.existsSync(targetDir) && !args.force) {
    const existing = fs.readdirSync(targetDir);
    if (existing.length > 0) {
      throw new Error(`Target directory is not empty: ${targetDir} (pass --force to overwrite)`);
    }
  }

  const filesCreated: string[] = [];
  for (const [relPath, content] of Object.entries(files)) {
    const full = path.join(targetDir, relPath);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content, 'utf8');
    filesCreated.push(full);
  }

  console.log(`[changeppt init] Created starter deck at ${targetDir}`);
  for (const f of filesCreated) {
    console.log(`  + ${path.relative(targetDir, f).replace(/\\/g, '/')}`);
  }
  const nextDeckArg = path.join(args.targetDir, 'deck.ts');
  const quotedDeckArg = /\s/.test(nextDeckArg) ? `"${nextDeckArg}"` : nextDeckArg;
  console.log(`\nNext steps:`);
  console.log(`  changeppt check ${quotedDeckArg}`);
  console.log(`  changeppt dev ${quotedDeckArg}`);
  console.log(`  changeppt build ${quotedDeckArg}`);

  return { dir: targetDir, filesCreated };
}
