import fs from 'node:fs';
import path from 'node:path';
import type { Browser } from 'playwright-core';

export type BrowserKind = 'auto' | 'chrome' | 'edge' | 'chromium';
export type GpuMode = 'd3d11' | 'swiftshader';

export interface DetectedBrowser {
  kind: 'chrome' | 'edge' | 'chromium';
  executablePath: string;
}

const CHROME_CANDIDATES = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
];

const EDGE_CANDIDATES = [
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
];

function findPlaywrightChromium(): string | null {
  const localAppData = process.env['LOCALAPPDATA'];
  if (!localAppData) return null;
  const cacheDir = path.join(localAppData, 'ms-playwright');
  if (!fs.existsSync(cacheDir)) return null;

  try {
    const entries = fs
      .readdirSync(cacheDir)
      .filter((n) => n.startsWith('chromium-'))
      .sort()
      .reverse();

    for (const dir of entries) {
      const candidates = [
        path.join(cacheDir, dir, 'chrome-win', 'chrome.exe'),
        path.join(cacheDir, dir, 'chrome-win64', 'chrome.exe'),
      ];
      for (const c of candidates) {
        if (fs.existsSync(c)) return c;
      }
    }
  } catch {
    return null;
  }
  return null;
}

export function detectBrowser(preferred: BrowserKind = 'auto'): DetectedBrowser {
  const tryList = (kind: 'chrome' | 'edge', list: string[]): DetectedBrowser | null => {
    for (const p of list) {
      if (fs.existsSync(p)) return { kind, executablePath: p };
    }
    return null;
  };

  if (preferred === 'chrome') {
    const hit = tryList('chrome', CHROME_CANDIDATES);
    if (!hit) throw new Error('Google Chrome executable not found on this machine.');
    return hit;
  }
  if (preferred === 'edge') {
    const hit = tryList('edge', EDGE_CANDIDATES);
    if (!hit) throw new Error('Microsoft Edge executable not found on this machine.');
    return hit;
  }
  if (preferred === 'chromium') {
    const hit = findPlaywrightChromium();
    if (!hit) throw new Error('Playwright Chromium executable not found in LOCALAPPDATA\\ms-playwright.');
    return { kind: 'chromium', executablePath: hit };
  }

  return (
    tryList('chrome', CHROME_CANDIDATES) ??
    tryList('edge', EDGE_CANDIDATES) ??
    (() => {
      const p = findPlaywrightChromium();
      return p ? { kind: 'chromium' as const, executablePath: p } : null;
    })() ??
    (() => {
      throw new Error('No local Chrome, Edge, or Playwright Chromium browser found.');
    })()
  );
}

export async function launchQABrowser(
  browserKind: BrowserKind = 'auto',
  gpuMode: GpuMode = 'd3d11',
): Promise<{ browser: Browser; detected: DetectedBrowser; gpuMode: GpuMode }> {
  // Lazy import playwright-core so `changeppt build` stays snappy and decoupled
  const { chromium } = await import('playwright-core');
  const detected = detectBrowser(browserKind);

  const gpuArgs =
    gpuMode === 'swiftshader'
      ? ['--use-gl=angle', '--use-angle=swiftshader-webgl', '--enable-unsafe-swiftshader']
      : ['--use-gl=angle', '--use-angle=d3d11'];

  const args = [
    '--headless=new',
    ...gpuArgs,
    '--ignore-gpu-blocklist',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    '--no-first-run',
    '--no-default-browser-check',
  ];

  const browser = await chromium.launch({
    executablePath: detected.executablePath,
    headless: true,
    args,
  });

  return { browser, detected, gpuMode };
}
