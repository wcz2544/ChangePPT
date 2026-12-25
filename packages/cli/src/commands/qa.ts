import { runM0QA } from '../qa/runner.js';
import type { BrowserKind, GpuMode } from '../qa/browser.js';

export interface QACommandArgs {
  htmlPath: string;
  full?: boolean;
  scene?: string;
  beat?: string;
  browser?: BrowserKind;
  gpu?: GpuMode;
  outDir?: string;
  quality?: 'high' | 'balanced' | 'lean';
  json?: boolean;
}

export async function runQACommand(args: QACommandArgs): Promise<boolean> {
  const report = await runM0QA({
    htmlPath: args.htmlPath,
    full: args.full,
    scene: args.scene,
    beat: args.beat,
    browser: args.browser,
    gpu: args.gpu,
    outDir: args.outDir,
    quality: args.quality,
  });

  if (args.json) {
    console.log(JSON.stringify(report, null, 2));
    return report.passed;
  }

  const modeTag = args.scene
    ? ` --scene ${args.scene}${args.beat ? ` --beat ${args.beat}` : ''}`
    : args.full
      ? ' --full'
      : '';
  console.log(`[changeppt qa${modeTag}] ${report.passed ? 'PASS' : 'FAIL'} (${report.browser} / ${report.gpuMode}, ${report.durationMs} ms)`);
  console.log(`  File     : ${report.htmlPath}`);
  console.log(`  Renderer : ${report.rendererInfo.renderer}`);
  if (report.contactSheetPath) {
    console.log(`  Sheet    : ${report.contactSheetPath}`);
  }
  if (report.preview480Path) {
    console.log(`  480px    : ${report.preview480Path}`);
  }
  if (report.typographyAudit.smallTextWarnings.length > 0) {
    console.log(`  FontWarn : ${report.typographyAudit.smallTextWarnings.join('; ')}`);
  }
  for (const c of report.checks) {
    const loc = !c.passed && c.sourceRef ? ` [${c.sourceRef}]` : '';
    console.log(`  [${c.passed ? 'PASS' : 'FAIL'}] ${c.name} — ${c.detail}${loc}`);
  }
  if (report.consoleErrors.length > 0) {
    console.log(`  Console Errors: ${report.consoleErrors.join(' | ')}`);
  }
  if (report.pageErrors.length > 0) {
    console.log(`  Page Errors: ${report.pageErrors.join(' | ')}`);
  }
  if (report.externalRequests.length > 0) {
    console.log(`  External Requests: ${report.externalRequests.join(' | ')}`);
  }
  return report.passed;
}
