import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import {
  compileDeckBundle,
  DeckCompileError,
  renderDevErrorOverlayHtml,
} from '../compiler/bundler.js';
import { formatDiagnostic } from '../compiler/ast-extractor.js';

export interface DevCommandArgs {
  deckPath: string;
  port?: number;
  host?: string;
  fontsDir?: string;
  silent?: boolean;
}

export interface DevServerHandle {
  url: string;
  port: number;
  buildId: () => number;
  lastError: () => string | null;
  triggerRebuild: () => Promise<void>;
  close: () => Promise<void>;
}

export async function startDevServer(args: DevCommandArgs): Promise<DevServerHandle> {
  const absDeckPath = path.resolve(args.deckPath);
  const projectDir = path.dirname(absDeckPath);
  const host = args.host ?? '127.0.0.1';
  const requestedPort = args.port ?? 4173;

  const log = (...msg: unknown[]) => {
    if (!args.silent) console.log(...msg);
  };
  const logErr = (...msg: unknown[]) => {
    if (!args.silent) console.error(...msg);
  };

  let buildId = 0;
  let currentHtml = '';
  let lastError: string | null = null;
  let watchedDirs = new Set<string>([projectDir]);
  const activeWatchers = new Map<string, fs.FSWatcher>();
  const sseClients = new Set<http.ServerResponse>();
  let building = false;
  let pendingRebuild = false;
  let debounceTimer: NodeJS.Timeout | null = null;
  let closed = false;

  const broadcastSSE = (payload: Record<string, unknown>) => {
    const frame = `data: ${JSON.stringify(payload)}\n\n`;
    for (const res of sseClients) {
      try {
        res.write(frame);
      } catch {
        sseClients.delete(res);
      }
    }
  };

  const syncWatchers = (extraFiles: string[]) => {
    if (closed) return;
    const dirs = new Set<string>([projectDir]);
    for (const f of extraFiles) {
      dirs.add(path.dirname(path.resolve(f)));
    }
    watchedDirs = dirs;

    for (const [dir, w] of activeWatchers.entries()) {
      if (!watchedDirs.has(dir)) {
        w.close();
        activeWatchers.delete(dir);
      }
    }

    for (const dir of watchedDirs) {
      if (activeWatchers.has(dir) || !fs.existsSync(dir)) continue;
      // Avoid duplicate recursive watchers when a parent directory is already watched recursively
      let covered = false;
      for (const existing of activeWatchers.keys()) {
        if (dir !== existing && dir.startsWith(existing + path.sep)) {
          covered = true;
          break;
        }
      }
      if (covered) continue;

      try {
        const watcher = fs.watch(dir, { recursive: true }, (_event, filename) => {
          if (closed) return;
          if (filename) {
            const norm = filename.toString().replace(/\\/g, '/');
            if (norm.startsWith('dist/') || norm.includes('/dist/') || norm.includes('node_modules')) {
              return;
            }
            if (!/\.(ts|tsx|mts|js|mjs|css|ttf|otf|woff2|glsl|wgsl)$/i.test(norm)) {
              return;
            }
          }
          scheduleRebuild();
        });
        watcher.on('error', () => {
          // Ignore transient watcher errors on atomic editor rename operations
        });
        activeWatchers.set(dir, watcher);
      } catch {
        // Fallback non-recursive watcher if recursive isn't supported
        try {
          const watcher = fs.watch(dir, () => {
            if (!closed) scheduleRebuild();
          });
          activeWatchers.set(dir, watcher);
        } catch {
          // ignore
        }
      }
    }
  };

  const doRebuild = async (isInitial = false): Promise<void> => {
    if (closed) return;
    if (building) {
      pendingRebuild = true;
      return;
    }
    building = true;
    try {
      const res = await compileDeckBundle({
        deckPath: absDeckPath,
        fontsDir: args.fontsDir,
        devLiveReload: true,
        allowOverCeiling: true,
      });
      buildId += 1;
      currentHtml = res.html;
      lastError = null;
      syncWatchers(res.watchedFiles);
      log(
        `[changeppt dev] #${buildId} rebuilt in ${res.buildTimeMs} ms (${(res.htmlBytes / 1024).toFixed(1)} KiB, sha256=${res.sha256.slice(0, 10)})`,
      );
      if (!isInitial) {
        broadcastSSE({
          type: 'reload',
          buildId,
          durationMs: res.buildTimeMs,
          sha256: res.sha256,
        });
      }
    } catch (err) {
      buildId += 1;
      const msg =
        err instanceof DeckCompileError
          ? err.diagnostics.map((d) => formatDiagnostic(d, projectDir)).join('\n')
          : err instanceof Error
            ? err.message
            : String(err);
      lastError = msg;
      currentHtml = renderDevErrorOverlayHtml('ChangePPT Dev — Compile Error', msg);
      logErr(`[changeppt dev] #${buildId} ERROR:\n${msg}`);
      if (!isInitial) {
        broadcastSSE({
          type: 'error',
          buildId,
          message: msg,
        });
      }
    } finally {
      building = false;
      if (pendingRebuild && !closed) {
        pendingRebuild = false;
        await doRebuild(false);
      }
    }
  };

  const scheduleRebuild = () => {
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      void doRebuild(false);
    }, 90);
  };

  await doRebuild(true);
  syncWatchers([]);

  const server = http.createServer((req, res) => {
    const reqUrl = new URL(req.url ?? '/', `http://${req.headers.host ?? host}`);
    if (reqUrl.pathname === '/events') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      });
      res.write(`retry: 500\n\ndata: ${JSON.stringify({ type: 'connected', buildId })}\n\n`);
      sseClients.add(res);
      req.on('close', () => {
        sseClients.delete(res);
      });
      return;
    }

    if (reqUrl.pathname === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: lastError === null, buildId, lastError }));
      return;
    }

    if (reqUrl.pathname === '/' || reqUrl.pathname === '/index.html') {
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      res.end(currentHtml);
      return;
    }

    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(requestedPort, host, () => {
      server.removeListener('error', reject);
      resolve();
    });
  });

  const addr = server.address();
  const actualPort = typeof addr === 'object' && addr ? addr.port : requestedPort;
  const url = `http://${host}:${actualPort}`;
  log(`[changeppt dev] Live preview running at ${url} (watching ${path.basename(absDeckPath)})`);

  return {
    url,
    port: actualPort,
    buildId: () => buildId,
    lastError: () => lastError,
    triggerRebuild: () => doRebuild(false),
    close: async () => {
      closed = true;
      if (debounceTimer) {
        clearTimeout(debounceTimer);
        debounceTimer = null;
      }
      for (const w of activeWatchers.values()) {
        w.close();
      }
      activeWatchers.clear();
      for (const res of sseClients) {
        try {
          res.end();
        } catch {
          // ignore
        }
      }
      sseClients.clear();
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
      });
    },
  };
}

export async function runDevCommand(args: DevCommandArgs): Promise<void> {
  const handle = await startDevServer(args);
  await new Promise<void>((resolve) => {
    const shutdown = () => {
      void handle.close().then(() => resolve());
    };
    process.once('SIGINT', shutdown);
    process.once('SIGTERM', shutdown);
  });
}
