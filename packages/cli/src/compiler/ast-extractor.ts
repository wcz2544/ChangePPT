import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import type { FontVoice } from './fonts.js';

export const TICKS_PER_SECOND = 48_000;

export const BUILTIN_TRANSITIONS = new Set<string>([
  'fade',
  'portal-in',
  'portal-out',
  'fold',
  'wash',
  'flaps',
  'slam',
  'daybreak',
  'line',
  'tear',
  'depth-dissolve',
]);

export const BUILTIN_FOLEY_IDS = new Set<string>([
  'type',
  'delete',
  'select',
  'paper',
  'whoosh',
  'water',
  'wind',
  'creak',
  'domino',
  'thud',
  'boom',
  'snap',
  'tick',
  'shimmer',
  'riser',
]);

export const BUILTIN_SYNTH_IDS = new Set<string>(['pad', 'bell', 'marimba', 'keys', 'sub']);

export const BUILTIN_BED_IDS = new Set<string>([
  'hum',
  'room',
  'strings',
  'organ',
  'choir',
  'air',
  'warm',
  'low',
]);

export const VALID_AUDIO_TRIGGERS = new Set<string>(['beat', 'transition', 'scene']);

const CORPORATE_TAKEOVER_TEMPLATE_CHARS =
  '年度战略汇报模板项目背景与议程核心优势价值关键里程碑交付跨部门协同推进预期增长图人工智能的未来这页太无聊了我来重写议程简介核心收益为什么幻灯片必须如此无聊';

export const COUNTER_BASE_CHARS = '0123456789-+.,%×^∞ ';

export const HUD_CORE_STRINGS =
  'ChangePPT Presenter Notes Keyboard Shortcuts Overview Autoplay Mute Fullscreen Blackout Toggle Locale Next beat scene Previous First last Jump Exit · → ← ↑ ↓ × — / ? | 0123456789:+-.,%()[]{}#';

export type DiagnosticSeverity = 'error' | 'warning';

export interface CompilerDiagnostic {
  severity: DiagnosticSeverity;
  code: string;
  message: string;
  file: string;
  line: number;
  col: number;
}

export interface LocalizedValue {
  zh?: string;
  en?: string;
  /** True if authored as a plain string rather than { zh, en }. */
  plain?: string;
  /** All unique string values present across locales. */
  all: string[];
}

export interface ExtractedTextStyle {
  voice: FontVoice;
  size: number;
  color: string;
  align?: 'left' | 'center' | 'right';
  weight?: number;
  lineHeight?: number;
  letterSpacing?: number;
  maxWidth?: number;
}

export interface ExtractedCopyText {
  id: string;
  kind: 'copy';
  value: LocalizedValue;
  style: ExtractedTextStyle;
  animate: 'run' | 'glyph';
  file: string;
  line: number;
  col: number;
}

export interface ExtractedVariantsText {
  id: string;
  kind: 'variants';
  values: Record<string, LocalizedValue>;
  style: ExtractedTextStyle;
  animate: 'run' | 'glyph';
  file: string;
  line: number;
  col: number;
}

export interface ExtractedCounterText {
  id: string;
  kind: 'counter';
  format: {
    prefix?: LocalizedValue;
    suffix?: LocalizedValue;
    decimals?: number;
    grouping?: boolean;
    extraChars?: string;
  };
  style: ExtractedTextStyle;
  animate: 'run' | 'glyph';
  file: string;
  line: number;
  col: number;
}

export type ExtractedTextSpec = ExtractedCopyText | ExtractedVariantsText | ExtractedCounterText;

export interface ExtractedBeat {
  id: string;
  enterTicks?: number;
  enterSec?: number;
  holdTicks?: number;
  holdSec?: number;
  delayTicks?: number;
  page?: string;
  notes?: LocalizedValue;
  file: string;
  line: number;
  col: number;
}

export interface ExtractedScene {
  id: string;
  file: string;
  line: number;
  col: number;
  title: LocalizedValue;
  exit?: {
    transition: string;
    durationTicks?: number;
    durationSec?: number;
    file: string;
    line: number;
    col: number;
  };
  hud?: {
    theme?: 'dark' | 'light';
    font?: FontVoice;
  };
  text: Record<string, ExtractedTextSpec>;
  beats: ExtractedBeat[];
}

export interface ExtractedDeck {
  id: string;
  file: string;
  title: LocalizedValue;
  defaultLocale: 'zh' | 'en';
  locales: Array<'zh' | 'en'>;
  quality?: 'high' | 'balanced' | 'lean';
  fonts: Partial<Record<FontVoice, string>>;
  customTransitions: string[];
  scenes: ExtractedScene[];
}

export interface ASTExtractionResult {
  deck: ExtractedDeck | null;
  diagnostics: CompilerDiagnostic[];
  /** Absolute paths of every local source file visited (for `changeppt dev` watcher). */
  watchedFiles: string[];
  /** Exact deduplicated, sorted closed character sets per voice. */
  voiceGlyphs: Record<FontVoice, string>;
  /** All extracted strings keyed by voice for metrics/layout. */
  voiceStrings: Record<FontVoice, string[]>;
  hasErrors: boolean;
}

export function formatDiagnostic(d: CompilerDiagnostic, baseDir?: string): string {
  const displayFile = baseDir ? path.relative(baseDir, d.file).replace(/\\/g, '/') : d.file.replace(/\\/g, '/');
  return `${displayFile || path.basename(d.file)}:${d.line}:${d.col} - ${d.severity} ${d.code}: ${d.message}`;
}

interface ParsedModule {
  filePath: string;
  sourceFile: ts.SourceFile;
  constDecls: Map<string, ts.Expression>;
  imports: Map<string, { specifier: string; importedName: string; isNamespace?: boolean }>;
  exports: Map<string, { kind: 'local'; localName: string; node: ts.Node } | { kind: 'reexport'; specifier: string; exportedName: string; node: ts.Node } | { kind: 'inline'; expr: ts.Expression }>;
  exportStars: Array<{ specifier: string; node: ts.Node }>;
  defaultExport: { kind: 'inline'; expr: ts.Expression } | { kind: 'ident'; name: string; node: ts.Node } | null;
}

type EvalOk = { ok: true; value: unknown };
type EvalErr = { ok: false; reason: string; node: ts.Node; filePath: string };
type EvalResult = EvalOk | EvalErr;

const VALID_VOICES = new Set<string>(['display', 'body', 'mono']);
const VALID_LOCALES = new Set<string>(['zh', 'en']);
const VALID_QUALITIES = new Set<string>(['high', 'balanced', 'lean']);

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function getLineCol(sf: ts.SourceFile, node: ts.Node): { line: number; col: number } {
  const pos = sf.getLineAndCharacterOfPosition(node.getStart(sf));
  return { line: pos.line + 1, col: pos.character + 1 };
}

function unwrapExpression(expr: ts.Expression): ts.Expression {
  let cur = expr;
  while (
    ts.isParenthesizedExpression(cur) ||
    ts.isAsExpression(cur) ||
    ts.isTypeAssertionExpression(cur) ||
    ts.isNonNullExpression(cur) ||
    (ts.isSatisfiesExpression && ts.isSatisfiesExpression(cur))
  ) {
    cur = cur.expression;
  }
  return cur;
}

function getPropertyKeyName(name: ts.PropertyName, evalFn: (e: ts.Expression) => EvalResult): { ok: true; key: string } | { ok: false; reason: string; node: ts.Node } {
  if (ts.isIdentifier(name) || ts.isPrivateIdentifier(name)) {
    return { ok: true, key: name.text };
  }
  if (ts.isStringLiteral(name) || ts.isNoSubstitutionTemplateLiteral(name) || ts.isNumericLiteral(name)) {
    return { ok: true, key: name.text };
  }
  if (ts.isComputedPropertyName(name)) {
    const res = evalFn(name.expression);
    if (!res.ok) return { ok: false, reason: res.reason, node: res.node };
    if (typeof res.value === 'string' || typeof res.value === 'number') {
      return { ok: true, key: String(res.value) };
    }
    return { ok: false, reason: 'Computed property key must evaluate to a string or number.', node: name.expression };
  }
  return { ok: false, reason: 'Unsupported property key syntax.', node: name };
}

function resolveLocalModulePath(fromFile: string, specifier: string): string | null {
  if (!specifier.startsWith('./') && !specifier.startsWith('../')) return null;
  const base = path.resolve(path.dirname(fromFile), specifier);
  const candidates = [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    base.replace(/\.js$/, '.ts'),
    base.replace(/\.js$/, '.tsx'),
    base.replace(/\.mjs$/, '.mts'),
    path.join(base, 'index.ts'),
    path.join(base, 'index.tsx'),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c) && fs.statSync(c).isFile()) {
      return path.resolve(c);
    }
  }
  return null;
}

function getCallIdentifierName(expr: ts.Expression): string | null {
  const inner = unwrapExpression(expr);
  if (ts.isIdentifier(inner)) return inner.text;
  if (ts.isPropertyAccessExpression(inner)) return inner.name.text;
  return null;
}

function isCallTo(node: ts.Expression, allowedNames: Set<string>): node is ts.CallExpression {
  const inner = unwrapExpression(node);
  if (!ts.isCallExpression(inner)) return false;
  const name = getCallIdentifierName(inner.expression);
  return name !== null && allowedNames.has(name);
}

function sortUniqueChars(chunks: Iterable<string>): string {
  const set = new Set<string>();
  for (const chunk of chunks) {
    for (const ch of chunk) {
      if (ch !== '\n' && ch !== '\r' && ch !== '\t') {
        set.add(ch);
      }
    }
  }
  return Array.from(set)
    .sort((a, b) => (a.codePointAt(0) ?? 0) - (b.codePointAt(0) ?? 0))
    .join('');
}

export function extractDeckAST(entryDeckPath: string): ASTExtractionResult {
  const absDeckPath = path.resolve(entryDeckPath);
  const diagnostics: CompilerDiagnostic[] = [];
  const moduleCache = new Map<string, ParsedModule>();
  const watchedSet = new Set<string>();

  const pushDiag = (
    severity: DiagnosticSeverity,
    code: string,
    message: string,
    file: string,
    line = 1,
    col = 1,
  ) => {
    diagnostics.push({ severity, code, message, file: path.resolve(file), line, col });
  };

  const pushNodeDiag = (
    severity: DiagnosticSeverity,
    code: string,
    message: string,
    file: string,
    node: ts.Node,
  ) => {
    const mod = moduleCache.get(path.resolve(file));
    if (mod) {
      const { line, col } = getLineCol(mod.sourceFile, node);
      pushDiag(severity, code, message, file, line, col);
    } else {
      pushDiag(severity, code, message, file, 1, 1);
    }
  };

  if (!fs.existsSync(absDeckPath)) {
    pushDiag('error', 'E_FILE_NOT_FOUND', `Deck file not found: ${absDeckPath}`, absDeckPath, 1, 1);
    return {
      deck: null,
      diagnostics,
      watchedFiles: [absDeckPath],
      voiceGlyphs: { display: '', body: '', mono: '' },
      voiceStrings: { display: [], body: [], mono: [] },
      hasErrors: true,
    };
  }

  function parseModule(filePath: string): ParsedModule | null {
    const abs = path.resolve(filePath);
    const cached = moduleCache.get(abs);
    if (cached) return cached;
    if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) return null;

    watchedSet.add(abs);
    const text = fs.readFileSync(abs, 'utf8');
    const kind = abs.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
    const sf = ts.createSourceFile(abs, text, ts.ScriptTarget.ES2022, true, kind);

    // Collect syntactic parse errors from TypeScript parser
    const parseDiags = (sf as ts.SourceFile & { parseDiagnostics?: ts.DiagnosticWithLocation[] }).parseDiagnostics;
    if (parseDiags && parseDiags.length > 0) {
      for (const pd of parseDiags) {
        const pos = pd.start !== undefined ? sf.getLineAndCharacterOfPosition(pd.start) : { line: 0, character: 0 };
        const msg = ts.flattenDiagnosticMessageText(pd.messageText, '\n');
        pushDiag('error', 'E_SYNTAX', msg, abs, pos.line + 1, pos.character + 1);
      }
    }

    const mod: ParsedModule = {
      filePath: abs,
      sourceFile: sf,
      constDecls: new Map(),
      imports: new Map(),
      exports: new Map(),
      exportStars: [],
      defaultExport: null,
    };

    for (const stmt of sf.statements) {
      // import ... from '...'
      if (ts.isImportDeclaration(stmt) && ts.isStringLiteral(stmt.moduleSpecifier)) {
        const specifier = stmt.moduleSpecifier.text;
        const clause = stmt.importClause;
        if (!clause || clause.isTypeOnly) continue;
        if (clause.name) {
          mod.imports.set(clause.name.text, { specifier, importedName: 'default' });
        }
        if (clause.namedBindings) {
          if (ts.isNamespaceImport(clause.namedBindings)) {
            mod.imports.set(clause.namedBindings.name.text, {
              specifier,
              importedName: '*',
              isNamespace: true,
            });
          } else if (ts.isNamedImports(clause.namedBindings)) {
            for (const el of clause.namedBindings.elements) {
              if (el.isTypeOnly) continue;
              const importedName = (el.propertyName ?? el.name).text;
              mod.imports.set(el.name.text, { specifier, importedName });
            }
          }
        }
        // Track sibling local modules even for side-effect imports
        const resolved = resolveLocalModulePath(abs, specifier);
        if (resolved) watchedSet.add(resolved);
        continue;
      }

      // export ... from '...' / export { a, b as c }
      if (ts.isExportDeclaration(stmt)) {
        if (stmt.isTypeOnly) continue;
        const spec = stmt.moduleSpecifier && ts.isStringLiteral(stmt.moduleSpecifier)
          ? stmt.moduleSpecifier.text
          : null;
        if (!stmt.exportClause && spec) {
          mod.exportStars.push({ specifier: spec, node: stmt });
          const resolved = resolveLocalModulePath(abs, spec);
          if (resolved) watchedSet.add(resolved);
        } else if (stmt.exportClause && ts.isNamedExports(stmt.exportClause)) {
          for (const el of stmt.exportClause.elements) {
            if (el.isTypeOnly) continue;
            const localOrImported = (el.propertyName ?? el.name).text;
            const exportedName = el.name.text;
            if (spec) {
              mod.exports.set(exportedName, {
                kind: 'reexport',
                specifier: spec,
                exportedName: localOrImported,
                node: el,
              });
              const resolved = resolveLocalModulePath(abs, spec);
              if (resolved) watchedSet.add(resolved);
            } else {
              mod.exports.set(exportedName, {
                kind: 'local',
                localName: localOrImported,
                node: el,
              });
            }
          }
        }
        continue;
      }

      // export default ...
      if (ts.isExportAssignment(stmt) && !stmt.isExportEquals) {
        const inner = unwrapExpression(stmt.expression);
        if (ts.isIdentifier(inner)) {
          mod.defaultExport = { kind: 'ident', name: inner.text, node: inner };
        } else {
          mod.defaultExport = { kind: 'inline', expr: inner };
        }
        continue;
      }

      // const foo = ... / export const foo = ...
      if (ts.isVariableStatement(stmt)) {
        const isExported = Boolean(stmt.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword));
        const isDefault = Boolean(stmt.modifiers?.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword));
        const isConst = Boolean(stmt.declarationList.flags & ts.NodeFlags.Const);

        for (const decl of stmt.declarationList.declarations) {
          if (ts.isIdentifier(decl.name) && decl.initializer) {
            if (isConst) {
              mod.constDecls.set(decl.name.text, decl.initializer);
            }
            if (isExported) {
              if (isDefault) {
                mod.defaultExport = { kind: 'inline', expr: decl.initializer };
              } else {
                mod.exports.set(decl.name.text, { kind: 'inline', expr: decl.initializer });
              }
            }
          }
        }
      }
    }

    moduleCache.set(abs, mod);
    return mod;
  }

  // Follow an exported symbol across re-exports and barrel `export * from`
  function resolveExportExpr(
    filePath: string,
    exportName: string,
    visited = new Set<string>(),
  ): { mod: ParsedModule; expr: ts.Expression } | null {
    const key = `${path.resolve(filePath)}::${exportName}`;
    if (visited.has(key)) return null;
    visited.add(key);

    const mod = parseModule(filePath);
    if (!mod) return null;

    if (exportName === 'default') {
      if (!mod.defaultExport) {
        // Also check explicit `export { foo as default }`
        const explicitDefault = mod.exports.get('default');
        if (!explicitDefault) return null;
        if (explicitDefault.kind === 'inline') return { mod, expr: explicitDefault.expr };
        if (explicitDefault.kind === 'reexport') {
          const target = resolveLocalModulePath(mod.filePath, explicitDefault.specifier);
          if (!target) return null;
          return resolveExportExpr(target, explicitDefault.exportedName, visited);
        }
        return resolveLocalSymbolExpr(mod, explicitDefault.localName, visited);
      }
      if (mod.defaultExport.kind === 'inline') {
        return { mod, expr: mod.defaultExport.expr };
      }
      return resolveLocalSymbolExpr(mod, mod.defaultExport.name, visited);
    }

    const exp = mod.exports.get(exportName);
    if (exp) {
      if (exp.kind === 'inline') return { mod, expr: exp.expr };
      if (exp.kind === 'local') return resolveLocalSymbolExpr(mod, exp.localName, visited);
      const target = resolveLocalModulePath(mod.filePath, exp.specifier);
      if (!target) return null;
      return resolveExportExpr(target, exp.exportedName, visited);
    }

    // Check `export * from '...'`
    for (const star of mod.exportStars) {
      const target = resolveLocalModulePath(mod.filePath, star.specifier);
      if (!target) continue;
      const hit = resolveExportExpr(target, exportName, visited);
      if (hit) return hit;
    }

    return null;
  }

  function resolveLocalSymbolExpr(
    mod: ParsedModule,
    name: string,
    visited = new Set<string>(),
  ): { mod: ParsedModule; expr: ts.Expression } | null {
    const localConst = mod.constDecls.get(name);
    if (localConst) {
      const inner = unwrapExpression(localConst);
      // If `const x = otherIdent`, keep tracing safely
      if (ts.isIdentifier(inner)) {
        const key = `${mod.filePath}#${name}`;
        if (!visited.has(key)) {
          visited.add(key);
          const next = resolveLocalSymbolExpr(mod, inner.text, visited);
          if (next) return next;
        }
      }
      return { mod, expr: localConst };
    }
    const imp = mod.imports.get(name);
    if (imp && !imp.isNamespace) {
      const target = resolveLocalModulePath(mod.filePath, imp.specifier);
      if (target) {
        return resolveExportExpr(target, imp.importedName, visited);
      }
    }
    return null;
  }

  // Static constant evaluator (never executes code!)
  function evalExpr(
    mod: ParsedModule,
    rawExpr: ts.Expression,
    stack = new Set<string>(),
    localScope?: Map<string, ts.Expression>,
  ): EvalResult {
    const expr = unwrapExpression(rawExpr);

    if (ts.isStringLiteral(expr) || ts.isNoSubstitutionTemplateLiteral(expr)) {
      return { ok: true, value: expr.text };
    }
    if (ts.isNumericLiteral(expr)) {
      return { ok: true, value: Number(expr.text) };
    }
    if (expr.kind === ts.SyntaxKind.TrueKeyword) return { ok: true, value: true };
    if (expr.kind === ts.SyntaxKind.FalseKeyword) return { ok: true, value: false };
    if (expr.kind === ts.SyntaxKind.NullKeyword) return { ok: true, value: null };
    if (ts.isIdentifier(expr)) {
      if (expr.text === 'undefined') return { ok: true, value: undefined };
      const stackKey = `${mod.filePath}#${localScope?.has(expr.text) ? 'local:' : ''}${expr.text}`;
      if (stack.has(stackKey)) {
        return { ok: false, reason: `Circular constant reference "${expr.text}".`, node: expr, filePath: mod.filePath };
      }
      const localBound = localScope?.get(expr.text);
      if (localBound) {
        const nextStack = new Set(stack);
        nextStack.add(stackKey);
        return evalExpr(mod, localBound, nextStack, localScope);
      }
      const resolved = resolveLocalSymbolExpr(mod, expr.text);
      if (!resolved) {
        return {
          ok: false,
          reason: `Runtime or un-evaluable identifier "${expr.text}" cannot be statically extracted.`,
          node: expr,
          filePath: mod.filePath,
        };
      }
      const nextStack = new Set(stack);
      nextStack.add(stackKey);
      return evalExpr(resolved.mod, resolved.expr, nextStack, resolved.mod === mod ? localScope : undefined);
    }

    if (ts.isPrefixUnaryExpression(expr)) {
      const operand = evalExpr(mod, expr.operand, stack, localScope);
      if (!operand.ok) return operand;
      if (typeof operand.value === 'number') {
        if (expr.operator === ts.SyntaxKind.MinusToken) return { ok: true, value: -operand.value };
        if (expr.operator === ts.SyntaxKind.PlusToken) return { ok: true, value: +operand.value };
      }
      if (expr.operator === ts.SyntaxKind.ExclamationToken) {
        return { ok: true, value: !operand.value };
      }
      return { ok: false, reason: 'Unsupported unary expression in static metadata.', node: expr, filePath: mod.filePath };
    }

    if (ts.isBinaryExpression(expr)) {
      const left = evalExpr(mod, expr.left, stack, localScope);
      if (!left.ok) return left;
      const right = evalExpr(mod, expr.right, stack, localScope);
      if (!right.ok) return right;
      const op = expr.operatorToken.kind;
      if (op === ts.SyntaxKind.PlusToken) {
        if (typeof left.value === 'string' || typeof right.value === 'string') {
          return { ok: true, value: `${String(left.value ?? '')}${String(right.value ?? '')}` };
        }
        if (typeof left.value === 'number' && typeof right.value === 'number') {
          return { ok: true, value: left.value + right.value };
        }
      }
      if (typeof left.value === 'number' && typeof right.value === 'number') {
        if (op === ts.SyntaxKind.MinusToken) return { ok: true, value: left.value - right.value };
        if (op === ts.SyntaxKind.AsteriskToken) return { ok: true, value: left.value * right.value };
        if (op === ts.SyntaxKind.SlashToken) return { ok: true, value: left.value / right.value };
        if (op === ts.SyntaxKind.PercentToken) return { ok: true, value: left.value % right.value };
        if (op === ts.SyntaxKind.AsteriskAsteriskToken) return { ok: true, value: left.value ** right.value };
      }
      return { ok: false, reason: 'Unsupported binary expression in static metadata.', node: expr, filePath: mod.filePath };
    }

    if (ts.isTemplateExpression(expr)) {
      let out = expr.head.text;
      for (const span of expr.templateSpans) {
        const val = evalExpr(mod, span.expression, stack, localScope);
        if (!val.ok) {
          return {
            ok: false,
            reason: `Dynamic template literal hole cannot be statically evaluated: ${val.reason}`,
            node: val.node,
            filePath: val.filePath,
          };
        }
        if (
          typeof val.value !== 'string' &&
          typeof val.value !== 'number' &&
          typeof val.value !== 'boolean'
        ) {
          return {
            ok: false,
            reason: 'Template literal hole must evaluate to a primitive string, number, or boolean.',
            node: span.expression,
            filePath: mod.filePath,
          };
        }
        out += String(val.value) + span.literal.text;
      }
      return { ok: true, value: out };
    }

    if (ts.isArrayLiteralExpression(expr)) {
      const arr: unknown[] = [];
      for (const el of expr.elements) {
        if (ts.isSpreadElement(el)) {
          const sp = evalExpr(mod, el.expression, stack, localScope);
          if (!sp.ok) return sp;
          if (!Array.isArray(sp.value)) {
            return { ok: false, reason: 'Spread element must evaluate to an array.', node: el, filePath: mod.filePath };
          }
          arr.push(...sp.value);
        } else {
          const val = evalExpr(mod, el, stack, localScope);
          if (!val.ok) return val;
          arr.push(val.value);
        }
      }
      return { ok: true, value: arr };
    }

    if (ts.isObjectLiteralExpression(expr)) {
      const obj: Record<string, unknown> = {};
      for (const prop of expr.properties) {
        if (ts.isSpreadAssignment(prop)) {
          const sp = evalExpr(mod, prop.expression, stack, localScope);
          if (!sp.ok) return sp;
          if (!isPlainObject(sp.value)) {
            return { ok: false, reason: 'Object spread must evaluate to a plain object.', node: prop, filePath: mod.filePath };
          }
          Object.assign(obj, sp.value);
        } else if (ts.isPropertyAssignment(prop)) {
          const key = getPropertyKeyName(prop.name, (e) => evalExpr(mod, e, stack, localScope));
          if (!key.ok) return { ok: false, reason: key.reason, node: key.node, filePath: mod.filePath };
          const val = evalExpr(mod, prop.initializer, stack, localScope);
          if (!val.ok) return val;
          obj[key.key] = val.value;
        } else if (ts.isShorthandPropertyAssignment(prop)) {
          const val = evalExpr(mod, prop.name, stack, localScope);
          if (!val.ok) return val;
          obj[prop.name.text] = val.value;
        } else {
          return { ok: false, reason: 'Unsupported object property (method/accessor) in static metadata.', node: prop, filePath: mod.filePath };
        }
      }
      return { ok: true, value: obj };
    }

    if (ts.isPropertyAccessExpression(expr)) {
      const base = evalExpr(mod, expr.expression, stack, localScope);
      if (!base.ok) return base;
      if (isPlainObject(base.value) && Object.prototype.hasOwnProperty.call(base.value, expr.name.text)) {
        return { ok: true, value: base.value[expr.name.text] };
      }
      return {
        ok: false,
        reason: `Cannot statically read property ".${expr.name.text}".`,
        node: expr,
        filePath: mod.filePath,
      };
    }

    if (ts.isElementAccessExpression(expr)) {
      const base = evalExpr(mod, expr.expression, stack, localScope);
      if (!base.ok) return base;
      const idx = evalExpr(mod, expr.argumentExpression, stack, localScope);
      if (!idx.ok) return idx;
      if (Array.isArray(base.value) && typeof idx.value === 'number') {
        return { ok: true, value: base.value[idx.value] };
      }
      if (isPlainObject(base.value) && (typeof idx.value === 'string' || typeof idx.value === 'number')) {
        return { ok: true, value: base.value[String(idx.value)] };
      }
      return {
        ok: false,
        reason: 'Cannot statically index expression.',
        node: expr,
        filePath: mod.filePath,
      };
    }

    if (ts.isCallExpression(expr)) {
      const fnName = getCallIdentifierName(expr.expression);
      if (fnName === 'secToTicks' && expr.arguments.length === 1) {
        const arg = evalExpr(mod, expr.arguments[0]!, stack, localScope);
        if (!arg.ok) return arg;
        if (typeof arg.value === 'number' && Number.isFinite(arg.value)) {
          return { ok: true, value: Math.max(0, Math.round(arg.value * TICKS_PER_SECOND)) };
        }
        return { ok: false, reason: 'secToTicks() argument must be a static number.', node: expr.arguments[0]!, filePath: mod.filePath };
      }
      if (fnName === 'ticksToSec' && expr.arguments.length === 1) {
        const arg = evalExpr(mod, expr.arguments[0]!, stack, localScope);
        if (!arg.ok) return arg;
        if (typeof arg.value === 'number' && Number.isFinite(arg.value)) {
          return { ok: true, value: arg.value / TICKS_PER_SECOND };
        }
        return { ok: false, reason: 'ticksToSec() argument must be a static number.', node: expr.arguments[0]!, filePath: mod.filePath };
      }
      return {
        ok: false,
        reason: `Dynamic function call "${fnName ?? '<expr>'}(...)" cannot be statically evaluated.`,
        node: expr,
        filePath: mod.filePath,
      };
    }

    return {
      ok: false,
      reason: `Dynamic expression (${ts.SyntaxKind[expr.kind]}) cannot be statically evaluated.`,
      node: expr,
      filePath: mod.filePath,
    };
  }

  function findObjectProperty(obj: ts.ObjectLiteralExpression, key: string): ts.PropertyAssignment | ts.ShorthandPropertyAssignment | null {
    // Walk in reverse JS evaluation order so later explicit properties or spread overrides win.
    for (let i = obj.properties.length - 1; i >= 0; i--) {
      const prop = obj.properties[i]!;
      if (ts.isPropertyAssignment(prop)) {
        if (ts.isIdentifier(prop.name) && prop.name.text === key) return prop;
        if (ts.isStringLiteral(prop.name) && prop.name.text === key) return prop;
      } else if (ts.isShorthandPropertyAssignment(prop) && prop.name.text === key) {
        return prop;
      }
    }
    return null;
  }

  function resolveEffectiveProperty(
    mod: ParsedModule,
    obj: ts.ObjectLiteralExpression,
    key: string,
    visited: Set<string> = new Set(),
  ): { mod: ParsedModule; expr: ts.Expression; node: ts.Node } | null {
    const objKey = `${mod.filePath}::obj:${obj.pos}`;
    if (visited.has(objKey)) return null;
    const nextVisited = new Set(visited);
    nextVisited.add(objKey);

    for (let i = obj.properties.length - 1; i >= 0; i--) {
      const prop = obj.properties[i]!;
      if (ts.isPropertyAssignment(prop)) {
        const matches =
          (ts.isIdentifier(prop.name) && prop.name.text === key) ||
          (ts.isStringLiteral(prop.name) && prop.name.text === key);
        if (matches) return { mod, expr: prop.initializer, node: prop };
      } else if (ts.isShorthandPropertyAssignment(prop) && prop.name.text === key) {
        return { mod, expr: prop.name, node: prop };
      } else if (ts.isSpreadAssignment(prop)) {
        const target = resolveObjectLiteralExpr(mod, prop.expression, nextVisited);
        if (target) {
          const hit = resolveEffectiveProperty(target.mod, target.obj, key, nextVisited);
          if (hit) return hit;
        }
      }
    }
    return null;
  }

  function resolveObjectLiteralExpr(
    mod: ParsedModule,
    expr: ts.Expression,
    stack: Set<string> = new Set(),
    state?: { circular: boolean },
  ): { mod: ParsedModule; obj: ts.ObjectLiteralExpression } | null {
    const inner = unwrapExpression(expr);
    if (ts.isObjectLiteralExpression(inner)) {
      const objKey = `${mod.filePath}::obj:${inner.pos}`;
      if (stack.has(objKey)) {
        if (state) state.circular = true;
        return null;
      }
      return { mod, obj: inner };
    }
    if (ts.isIdentifier(inner)) {
      const key = `${mod.filePath}::id:${inner.text}`;
      if (stack.has(key)) {
        if (state) state.circular = true;
        return null;
      }
      const resolved = resolveLocalSymbolExpr(mod, inner.text);
      if (!resolved) return null;
      const nextStack = new Set(stack);
      nextStack.add(key);
      return resolveObjectLiteralExpr(resolved.mod, resolved.expr, nextStack, state);
    }
    if (ts.isPropertyAccessExpression(inner)) {
      const baseExpr = unwrapExpression(inner.expression);
      const propName = inner.name.text;
      // Support namespace import member access: `import * as parts from './parts.js'; ...parts.base`
      if (ts.isIdentifier(baseExpr)) {
        const imp = mod.imports.get(baseExpr.text);
        if (imp && imp.isNamespace) {
          const target = resolveLocalModulePath(mod.filePath, imp.specifier);
          if (!target) return null;
          const exp = resolveExportExpr(target, propName);
          if (!exp) return null;
          const key = `${exp.mod.filePath}::ns:${propName}`;
          if (stack.has(key)) {
            if (state) state.circular = true;
            return null;
          }
          const nextStack = new Set(stack);
          nextStack.add(key);
          return resolveObjectLiteralExpr(exp.mod, exp.expr, nextStack, state);
        }
      }
      const baseObj = resolveObjectLiteralExpr(mod, inner.expression, stack, state);
      if (!baseObj) return null;
      const baseKey = `${baseObj.mod.filePath}::obj:${baseObj.obj.pos}`;
      const hit = resolveEffectiveProperty(baseObj.mod, baseObj.obj, propName, stack);
      if (!hit) return null;
      const key = `${hit.mod.filePath}::prop:${hit.node.pos}:${propName}`;
      if (stack.has(key)) {
        if (state) state.circular = true;
        return null;
      }
      const nextStack = new Set(stack);
      nextStack.add(baseKey);
      nextStack.add(key);
      return resolveObjectLiteralExpr(hit.mod, hit.expr, nextStack, state);
    }
    if (ts.isElementAccessExpression(inner)) {
      const idxRes = evalExpr(mod, inner.argumentExpression);
      if (!idxRes.ok || (typeof idxRes.value !== 'string' && typeof idxRes.value !== 'number')) {
        return null;
      }
      const propName = String(idxRes.value);
      const baseObj = resolveObjectLiteralExpr(mod, inner.expression, stack, state);
      if (!baseObj) return null;
      const baseKey = `${baseObj.mod.filePath}::obj:${baseObj.obj.pos}`;
      const hit = resolveEffectiveProperty(baseObj.mod, baseObj.obj, propName, stack);
      if (!hit) return null;
      const key = `${hit.mod.filePath}::elem:${hit.node.pos}:${propName}`;
      if (stack.has(key)) {
        if (state) state.circular = true;
        return null;
      }
      const nextStack = new Set(stack);
      nextStack.add(baseKey);
      nextStack.add(key);
      return resolveObjectLiteralExpr(hit.mod, hit.expr, nextStack, state);
    }
    return null;
  }

  function flattenObjectLiteralProps(
    mod: ParsedModule,
    obj: ts.ObjectLiteralExpression,
    scopeLabel: string,
    stack: Set<string> = new Set(),
  ): { entries: Map<string, { mod: ParsedModule; expr: ts.Expression; node: ts.Node }>; hadError: boolean } {
    const entries = new Map<string, { mod: ParsedModule; expr: ts.Expression; node: ts.Node }>();
    let hadError = false;
    const objKey = `${mod.filePath}::obj:${obj.pos}`;
    const baseStack = new Set(stack);
    baseStack.add(objKey);

    for (const prop of obj.properties) {
      if (ts.isSpreadAssignment(prop)) {
        const spInner = unwrapExpression(prop.expression);
        const state = { circular: false };
        const targetObj = resolveObjectLiteralExpr(mod, spInner, baseStack, state);
        if (state.circular) {
          pushNodeDiag(
            'error',
            'E_CIRCULAR_SPREAD',
            `Circular spread "${spInner.getText(mod.sourceFile)}" inside ${scopeLabel}.`,
            mod.filePath,
            prop,
          );
          hadError = true;
          continue;
        }
        if (!targetObj) {
          const spRes = evalExpr(mod, prop.expression);
          pushNodeDiag(
            'error',
            'E_DYNAMIC_EXPR',
            `Non-static spread assignment inside ${scopeLabel} cannot be statically analyzed: ${spRes.ok ? 'must resolve to a static object literal' : spRes.reason}`,
            spRes.ok ? mod.filePath : spRes.filePath,
            spRes.ok ? prop : spRes.node,
          );
          hadError = true;
          continue;
        }
        const targetKey = `${targetObj.mod.filePath}::obj:${targetObj.obj.pos}`;
        if (baseStack.has(targetKey)) {
          pushNodeDiag(
            'error',
            'E_CIRCULAR_SPREAD',
            `Circular spread "${spInner.getText(mod.sourceFile)}" inside ${scopeLabel}.`,
            mod.filePath,
            prop,
          );
          hadError = true;
          continue;
        }
        const nextStack = new Set(baseStack);
        nextStack.add(targetKey);
        if (ts.isIdentifier(spInner)) {
          nextStack.add(`${mod.filePath}::id:${spInner.text}`);
        }
        const nested = flattenObjectLiteralProps(targetObj.mod, targetObj.obj, scopeLabel, nextStack);
        if (nested.hadError) hadError = true;
        for (const [k, v] of nested.entries) entries.set(k, v);
        continue;
      }

      if (ts.isPropertyAssignment(prop)) {
        const keyRes = getPropertyKeyName(prop.name, (e) => evalExpr(mod, e));
        if (!keyRes.ok) {
          pushNodeDiag('error', 'E_DYNAMIC_EXPR', keyRes.reason, mod.filePath, keyRes.node);
          hadError = true;
          continue;
        }
        entries.set(keyRes.key, { mod, expr: prop.initializer, node: prop.name });
      } else if (ts.isShorthandPropertyAssignment(prop)) {
        entries.set(prop.name.text, { mod, expr: prop.name, node: prop.name });
      } else if (
        ts.isMethodDeclaration(prop) &&
        (ts.isIdentifier(prop.name) || ts.isStringLiteral(prop.name)) &&
        prop.name.text === 'mount' &&
        scopeLabel === 'defineScene()'
      ) {
        // Inline mount(ctx) {} method on scene object literals is valid runtime code; skip during metadata flattening.
      } else {
        pushNodeDiag('error', 'E_DYNAMIC_EXPR', `Unsupported property inside ${scopeLabel}.`, mod.filePath, prop);
        hadError = true;
      }
    }
    return { entries, hadError };
  }

  function flattenArrayLiteralElements(
    mod: ParsedModule,
    rawExpr: ts.Expression,
    scopeLabel: string,
    stack: Set<string> = new Set(),
  ): { items: Array<{ mod: ParsedModule; expr: ts.Expression }>; ok: boolean } {
    const inner = unwrapExpression(rawExpr);
    if (ts.isIdentifier(inner)) {
      const stackKey = `${mod.filePath}::${inner.text}`;
      if (stack.has(stackKey)) {
        pushNodeDiag('error', 'E_DYNAMIC_EXPR', `Circular array reference "${inner.text}" in ${scopeLabel}.`, mod.filePath, inner);
        return { items: [], ok: false };
      }
      const resolved = resolveLocalSymbolExpr(mod, inner.text);
      if (!resolved) {
        pushNodeDiag('error', 'E_DYNAMIC_EXPR', `Cannot statically resolve array identifier "${inner.text}" in ${scopeLabel}.`, mod.filePath, inner);
        return { items: [], ok: false };
      }
      const nextStack = new Set(stack);
      nextStack.add(stackKey);
      return flattenArrayLiteralElements(resolved.mod, resolved.expr, scopeLabel, nextStack);
    }
    if (!ts.isArrayLiteralExpression(inner)) {
      pushNodeDiag('error', 'E_DYNAMIC_EXPR', `${scopeLabel} must be a static array literal.`, mod.filePath, inner);
      return { items: [], ok: false };
    }
    const items: Array<{ mod: ParsedModule; expr: ts.Expression }> = [];
    let ok = true;
    for (const el of inner.elements) {
      if (ts.isSpreadElement(el)) {
        const sub = flattenArrayLiteralElements(mod, el.expression, `${scopeLabel} spread`, stack);
        if (!sub.ok) ok = false;
        items.push(...sub.items);
      } else {
        items.push({ mod, expr: el });
      }
    }
    return { items, ok };
  }

  function warnOrErrorNonStaticSpreads(mod: ParsedModule, obj: ts.ObjectLiteralExpression, scopeLabel: string): boolean {
    const flat = flattenObjectLiteralProps(mod, obj, scopeLabel);
    return flat.hadError;
  }

  function getPropExpr(prop: ts.PropertyAssignment | ts.ShorthandPropertyAssignment): ts.Expression {
    return ts.isPropertyAssignment(prop) ? prop.initializer : prop.name;
  }

  function parseLocalizedValue(
    mod: ParsedModule,
    rawExpr: ts.Expression,
    fieldDesc: string,
  ): LocalizedValue | null {
    const inner = unwrapExpression(rawExpr);
    // Inspect object literal properties individually so ALL dynamic locale errors report at exact file:line:col
    if (ts.isObjectLiteralExpression(inner)) {
      let zh: string | undefined;
      let en: string | undefined;
      const all: string[] = [];
      let hadError = false;
      for (const prop of inner.properties) {
        if (ts.isSpreadAssignment(prop)) {
          const sp = evalExpr(mod, prop.expression);
          if (!sp.ok || !isPlainObject(sp.value)) {
            pushNodeDiag(
              'error',
              sp.ok ? 'E_INVALID_FIELD' : 'E_DYNAMIC_EXPR',
              `Invalid static expression in ${fieldDesc}: ${sp.ok ? 'spread must evaluate to an object' : sp.reason}`,
              sp.ok ? mod.filePath : sp.filePath,
              sp.ok ? prop : sp.node,
            );
            hadError = true;
            continue;
          }
          for (const [sk, sv] of Object.entries(sp.value)) {
            if (typeof sv === 'string') {
              if (sk === 'zh') zh = sv;
              if (sk === 'en') en = sv;
              all.push(sv);
            }
          }
          continue;
        }
        if (ts.isPropertyAssignment(prop) || ts.isShorthandPropertyAssignment(prop)) {
          const kRes = getPropertyKeyName(prop.name, (e) => evalExpr(mod, e));
          if (!kRes.ok) {
            pushNodeDiag('error', 'E_DYNAMIC_EXPR', `Invalid key in ${fieldDesc}: ${kRes.reason}`, mod.filePath, kRes.node);
            hadError = true;
            continue;
          }
          const vRes = evalExpr(mod, getPropExpr(prop));
          if (!vRes.ok) {
            pushNodeDiag(
              'error',
              'E_DYNAMIC_EXPR',
              `Invalid static expression in ${fieldDesc}.${kRes.key}: ${vRes.reason}`,
              vRes.filePath,
              vRes.node,
            );
            hadError = true;
            continue;
          }
          if (typeof vRes.value !== 'string') {
            pushNodeDiag('error', 'E_INVALID_FIELD', `${fieldDesc}.${kRes.key} must be a string.`, mod.filePath, getPropExpr(prop));
            hadError = true;
            continue;
          }
          if (kRes.key === 'zh') zh = vRes.value;
          if (kRes.key === 'en') en = vRes.value;
          all.push(vRes.value);
        } else {
          pushNodeDiag('error', 'E_DYNAMIC_EXPR', `Unsupported property in ${fieldDesc}.`, mod.filePath, prop);
          hadError = true;
        }
      }
      if (hadError) return null;
      if (all.length === 0) {
        pushNodeDiag('error', 'E_MISSING_FIELD', `${fieldDesc} localized object must contain at least one string locale.`, mod.filePath, rawExpr);
        return null;
      }
      return { zh, en, all };
    }

    const res = evalExpr(mod, rawExpr);
    if (!res.ok) {
      pushNodeDiag('error', 'E_DYNAMIC_EXPR', `Invalid static expression in ${fieldDesc}: ${res.reason}`, res.filePath, res.node);
      return null;
    }
    const val = res.value;
    if (typeof val === 'string') {
      return { plain: val, zh: val, en: val, all: [val] };
    }
    if (isPlainObject(val)) {
      const zh = typeof val['zh'] === 'string' ? val['zh'] : undefined;
      const en = typeof val['en'] === 'string' ? val['en'] : undefined;
      const all: string[] = [];
      for (const v of Object.values(val)) {
        if (typeof v === 'string') {
          all.push(v);
        } else if (v !== undefined) {
          pushNodeDiag('error', 'E_INVALID_FIELD', `${fieldDesc} locale entries must be strings.`, mod.filePath, rawExpr);
          return null;
        }
      }
      if (all.length === 0) {
        pushNodeDiag('error', 'E_MISSING_FIELD', `${fieldDesc} localized object must contain at least one string locale.`, mod.filePath, rawExpr);
        return null;
      }
      return { zh, en, all };
    }
    pushNodeDiag('error', 'E_INVALID_FIELD', `${fieldDesc} must be a static string or { zh, en } object.`, mod.filePath, rawExpr);
    return null;
  }

  function extractTextStyle(
    mod: ParsedModule,
    styleExpr: ts.Expression,
    fieldDesc: string,
  ): ExtractedTextStyle | null {
    const res = evalExpr(mod, styleExpr);
    if (!res.ok) {
      pushNodeDiag('error', 'E_DYNAMIC_EXPR', `Invalid style in ${fieldDesc}: ${res.reason}`, res.filePath, res.node);
      return null;
    }
    if (!isPlainObject(res.value)) {
      pushNodeDiag('error', 'E_INVALID_FIELD', `${fieldDesc}.style must be an object.`, mod.filePath, styleExpr);
      return null;
    }
    const voiceRaw = res.value['voice'];
    if (typeof voiceRaw !== 'string' || !VALID_VOICES.has(voiceRaw)) {
      pushNodeDiag(
        'error',
        'E_INVALID_VOICE',
        `${fieldDesc}.style.voice must be one of "display", "body", "mono".`,
        mod.filePath,
        styleExpr,
      );
      return null;
    }
    const sizeRaw = res.value['size'];
    if (typeof sizeRaw !== 'number' || !Number.isFinite(sizeRaw) || sizeRaw <= 0) {
      pushNodeDiag('error', 'E_MISSING_FIELD', `${fieldDesc}.style.size must be a positive number.`, mod.filePath, styleExpr);
      return null;
    }
    const colorRaw = res.value['color'];
    if (typeof colorRaw !== 'string' || colorRaw.length === 0) {
      pushNodeDiag('error', 'E_MISSING_FIELD', `${fieldDesc}.style.color must be a non-empty color string.`, mod.filePath, styleExpr);
      return null;
    }
    const alignRaw = res.value['align'];
    const align = alignRaw === 'left' || alignRaw === 'center' || alignRaw === 'right' ? alignRaw : undefined;
    return {
      voice: voiceRaw as FontVoice,
      size: sizeRaw,
      color: colorRaw,
      align,
      weight: typeof res.value['weight'] === 'number' ? res.value['weight'] : undefined,
      lineHeight: typeof res.value['lineHeight'] === 'number' ? res.value['lineHeight'] : undefined,
      letterSpacing: typeof res.value['letterSpacing'] === 'number' ? res.value['letterSpacing'] : undefined,
      maxWidth: typeof res.value['maxWidth'] === 'number' ? res.value['maxWidth'] : undefined,
    };
  }

  function extractSceneFromObject(
    mod: ParsedModule,
    obj: ts.ObjectLiteralExpression,
    validTransitions: Set<string>,
  ): ExtractedScene | null {
    const lc = getLineCol(mod.sourceFile, obj);
    let ok = true;

    if (warnOrErrorNonStaticSpreads(mod, obj, 'defineScene()')) {
      ok = false;
    }

    // id
    const idEff = resolveEffectiveProperty(mod, obj, 'id');
    let sceneId = '';
    if (!idEff) {
      pushNodeDiag('error', 'E_MISSING_FIELD', 'defineScene() is missing required field "id".', mod.filePath, obj);
      ok = false;
    } else {
      const idRes = evalExpr(idEff.mod, idEff.expr);
      if (!idRes.ok) {
        pushNodeDiag('error', 'E_DYNAMIC_EXPR', `Scene "id" must be static: ${idRes.reason}`, idRes.filePath, idRes.node);
        ok = false;
      } else if (typeof idRes.value !== 'string' || !idRes.value.trim()) {
        pushNodeDiag('error', 'E_INVALID_FIELD', 'Scene "id" must be a non-empty string.', idEff.mod.filePath, idEff.expr);
        ok = false;
      } else {
        sceneId = idRes.value.trim();
      }
    }

    // title
    const titleEff = resolveEffectiveProperty(mod, obj, 'title');
    let title: LocalizedValue = { all: [] };
    if (!titleEff) {
      pushNodeDiag('error', 'E_MISSING_FIELD', `Scene "${sceneId || '<unknown>'}" is missing required field "title".`, mod.filePath, obj);
      ok = false;
    } else {
      const parsed = parseLocalizedValue(titleEff.mod, titleEff.expr, `scene "${sceneId || '<unknown>'}".title`);
      if (parsed) title = parsed;
      else ok = false;
    }

    // exit transition validation
    let exit: ExtractedScene['exit'];
    const exitProp = findObjectProperty(obj, 'exit');
    if (exitProp) {
      const exitExpr = unwrapExpression(getPropExpr(exitProp));
      const exitRes = evalExpr(mod, exitExpr);
      if (!exitRes.ok) {
        pushNodeDiag('error', 'E_DYNAMIC_EXPR', `Scene "${sceneId}" exit config must be static: ${exitRes.reason}`, exitRes.filePath, exitRes.node);
        ok = false;
      } else if (!isPlainObject(exitRes.value)) {
        pushNodeDiag('error', 'E_INVALID_FIELD', `Scene "${sceneId}" exit config must be an object.`, mod.filePath, exitExpr);
        ok = false;
      } else {
        const trNode = ts.isObjectLiteralExpression(exitExpr)
          ? (findObjectProperty(exitExpr, 'transition') ?? exitExpr)
          : exitExpr;
        const trPos = getLineCol(mod.sourceFile, trNode);
        const trName = exitRes.value['transition'];
        if (typeof trName !== 'string' || !trName.trim()) {
          pushNodeDiag('error', 'E_MISSING_FIELD', `Scene "${sceneId}" exit.transition must be a non-empty string.`, mod.filePath, trNode);
          ok = false;
        } else if (!validTransitions.has(trName)) {
          pushNodeDiag(
            'error',
            'E_INVALID_TRANSITION',
            `Unknown exit transition "${trName}" in scene "${sceneId}". Valid built-ins: ${Array.from(BUILTIN_TRANSITIONS).join(', ')}.`,
            mod.filePath,
            trNode,
          );
          ok = false;
        } else {
          exit = {
            transition: trName,
            durationTicks: typeof exitRes.value['durationTicks'] === 'number' ? exitRes.value['durationTicks'] : undefined,
            durationSec: typeof exitRes.value['durationSec'] === 'number' ? exitRes.value['durationSec'] : undefined,
            file: mod.filePath,
            line: trPos.line,
            col: trPos.col,
          };
        }
      }
    }

    // hud
    let hud: ExtractedScene['hud'];
    const hudProp = findObjectProperty(obj, 'hud');
    if (hudProp) {
      const hudRes = evalExpr(mod, getPropExpr(hudProp));
      if (hudRes.ok && isPlainObject(hudRes.value)) {
        const theme = hudRes.value['theme'] === 'light' || hudRes.value['theme'] === 'dark' ? hudRes.value['theme'] : undefined;
        const font = typeof hudRes.value['font'] === 'string' && VALID_VOICES.has(hudRes.value['font'])
          ? (hudRes.value['font'] as FontVoice)
          : undefined;
        hud = { theme, font };
      }
    }

    // text blocks (recursive static object & spread flattening in JS evaluation order; last property wins!)
    const textSpecs: Record<string, ExtractedTextSpec> = {};
    const textEff = resolveEffectiveProperty(mod, obj, 'text');
    if (!textEff) {
      pushNodeDiag('error', 'E_MISSING_FIELD', `Scene "${sceneId || '<unknown>'}" is missing required field "text".`, mod.filePath, obj);
      ok = false;
    } else {
      const textMod = textEff.mod;
      const textTarget = resolveObjectLiteralExpr(textMod, textEff.expr);
      if (!textTarget) {
        pushNodeDiag('error', 'E_DYNAMIC_EXPR', `Scene "${sceneId}".text must be a static object literal.`, textMod.filePath, textEff.expr);
        ok = false;
      } else {
        const textExpr = textTarget.obj;
        const resolvedTextMod = textTarget.mod;
        // Check duplicates among direct explicit properties on textExpr itself
        const directExplicitKeys = new Set<string>();
        for (const prop of textExpr.properties) {
          if (ts.isPropertyAssignment(prop) || ts.isShorthandPropertyAssignment(prop)) {
            const keyRes = getPropertyKeyName(prop.name, (e) => evalExpr(resolvedTextMod, e));
            if (keyRes.ok) {
              if (directExplicitKeys.has(keyRes.key)) {
                pushNodeDiag(
                  'error',
                  'E_DUPLICATE_TEXT_KEY',
                  `Duplicate text key "${keyRes.key}" in scene "${sceneId}".`,
                  resolvedTextMod.filePath,
                  prop.name,
                );
                ok = false;
              }
              directExplicitKeys.add(keyRes.key);
            }
          }
        }

        const flatText = flattenObjectLiteralProps(resolvedTextMod, textExpr, `scene "${sceneId}".text`);
        if (flatText.hadError) ok = false;

        for (const [key, entryNode] of flatText.entries) {
          const pMod = entryNode.mod;
          const specTarget = resolveObjectLiteralExpr(pMod, entryNode.expr);
          if (!specTarget) {
            const rawExpr = unwrapExpression(entryNode.expr);
            // Try folding const expression for clearer error message
            const folded = evalExpr(pMod, rawExpr);
            if (!folded.ok) {
              pushNodeDiag('error', 'E_DYNAMIC_EXPR', `text.${key} must be a static object: ${folded.reason}`, folded.filePath, folded.node);
              ok = false;
            } else {
              pushNodeDiag('error', 'E_INVALID_FIELD', `text.${key} must be defined as an object literal with kind, style, and value/values/format.`, pMod.filePath, rawExpr);
              ok = false;
            }
            continue;
          }

          const specLc = getLineCol(pMod.sourceFile, entryNode.node);
          const specExpr = specTarget.obj;
          const mod = specTarget.mod;
          if (warnOrErrorNonStaticSpreads(mod, specExpr, `scene "${sceneId}".text.${key}`)) {
            ok = false;
          }
          const kindProp = findObjectProperty(specExpr, 'kind');
          if (!kindProp) {
            pushNodeDiag('error', 'E_MISSING_FIELD', `Scene "${sceneId}" text.${key} is missing required "kind".`, mod.filePath, specExpr);
            ok = false;
            continue;
          }
          const kindRes = evalExpr(mod, getPropExpr(kindProp));
          if (!kindRes.ok || typeof kindRes.value !== 'string') {
            pushNodeDiag('error', 'E_DYNAMIC_EXPR', `Scene "${sceneId}" text.${key}.kind must be a static string.`, mod.filePath, getPropExpr(kindProp));
            ok = false;
            continue;
          }
          const kind = kindRes.value;

          const styleProp = findObjectProperty(specExpr, 'style');
          if (!styleProp) {
            pushNodeDiag('error', 'E_MISSING_FIELD', `Scene "${sceneId}" text.${key} is missing required "style".`, mod.filePath, specExpr);
            ok = false;
            continue;
          }
          const style = extractTextStyle(mod, getPropExpr(styleProp), `scene "${sceneId}".text.${key}`);
          if (!style) {
            ok = false;
            continue;
          }

          // Non-blocking aesthetic warning: auditorium / 480px small-window readability floor
          if (style.voice === 'display' && style.size < 48) {
            pushNodeDiag(
              'warning',
              'W_SMALL_READABLE_FONT',
              `Display text "${key}" in scene "${sceneId}" uses ${style.size}px (< 48px minimum for auditorium & 480px readability).`,
              pMod.filePath,
              entryNode.node,
            );
          } else if (style.voice === 'body' && style.size < 24) {
            pushNodeDiag(
              'warning',
              'W_SMALL_READABLE_FONT',
              `Body text "${key}" in scene "${sceneId}" uses ${style.size}px (< 24px minimum for auditorium & 480px readability).`,
              pMod.filePath,
              entryNode.node,
            );
          }

          let animate: 'run' | 'glyph' = 'run';
          const animProp = findObjectProperty(specExpr, 'animate');
          if (animProp) {
            const animRes = evalExpr(mod, getPropExpr(animProp));
            if (animRes.ok && (animRes.value === 'run' || animRes.value === 'glyph')) {
              animate = animRes.value;
            }
          }

          if (kind === 'copy') {
            const valProp = findObjectProperty(specExpr, 'value');
            if (!valProp) {
              pushNodeDiag('error', 'E_MISSING_FIELD', `Scene "${sceneId}" text.${key} (copy) is missing required "value".`, mod.filePath, specExpr);
              ok = false;
              continue;
            }
            const parsedVal = parseLocalizedValue(mod, getPropExpr(valProp), `scene "${sceneId}".text.${key}.value`);
            if (!parsedVal) {
              ok = false;
              continue;
            }
            textSpecs[key] = {
              id: key,
              kind: 'copy',
              value: parsedVal,
              style,
              animate,
              file: mod.filePath,
              line: specLc.line,
              col: specLc.col,
            };
          } else if (kind === 'variants') {
            const valsProp = findObjectProperty(specExpr, 'values');
            if (!valsProp) {
              pushNodeDiag('error', 'E_MISSING_FIELD', `Scene "${sceneId}" text.${key} (variants) is missing required "values".`, mod.filePath, specExpr);
              ok = false;
              continue;
            }
            const valsExpr = unwrapExpression(getPropExpr(valsProp));
            const values: Record<string, LocalizedValue> = {};
            if (ts.isObjectLiteralExpression(valsExpr)) {
              for (const vp of valsExpr.properties) {
                if (!ts.isPropertyAssignment(vp)) {
                  pushNodeDiag('error', 'E_DYNAMIC_EXPR', `Scene "${sceneId}".text.${key}.values must use static property assignments.`, mod.filePath, vp);
                  ok = false;
                  continue;
                }
                const vk = getPropertyKeyName(vp.name, (e) => evalExpr(mod, e));
                if (!vk.ok) {
                  pushNodeDiag('error', 'E_DYNAMIC_EXPR', vk.reason, mod.filePath, vk.node);
                  ok = false;
                  continue;
                }
                const lv = parseLocalizedValue(mod, vp.initializer, `scene "${sceneId}".text.${key}.values.${vk.key}`);
                if (!lv) {
                  ok = false;
                  continue;
                }
                values[vk.key] = lv;
              }
            } else {
              // Allow folded const object of variants
              const folded = evalExpr(mod, valsExpr);
              if (!folded.ok || !isPlainObject(folded.value)) {
                pushNodeDiag(
                  'error',
                  'E_DYNAMIC_EXPR',
                  `Scene "${sceneId}".text.${key}.values must be a static object: ${folded.ok ? 'not an object' : folded.reason}`,
                  folded.ok ? mod.filePath : folded.filePath,
                  folded.ok ? valsExpr : folded.node,
                );
                ok = false;
                continue;
              }
              for (const [vk, vv] of Object.entries(folded.value)) {
                if (typeof vv === 'string') {
                  values[vk] = { plain: vv, zh: vv, en: vv, all: [vv] };
                } else if (isPlainObject(vv)) {
                  const all = Object.values(vv).filter((x): x is string => typeof x === 'string');
                  values[vk] = {
                    zh: typeof vv['zh'] === 'string' ? vv['zh'] : undefined,
                    en: typeof vv['en'] === 'string' ? vv['en'] : undefined,
                    all,
                  };
                } else {
                  pushNodeDiag('error', 'E_INVALID_FIELD', `Scene "${sceneId}".text.${key}.values.${vk} must be a string or localized object.`, mod.filePath, valsExpr);
                  ok = false;
                }
              }
            }
            textSpecs[key] = {
              id: key,
              kind: 'variants',
              values,
              style,
              animate,
              file: mod.filePath,
              line: specLc.line,
              col: specLc.col,
            };
          } else if (kind === 'counter') {
            const fmtProp = findObjectProperty(specExpr, 'format');
            if (!fmtProp) {
              pushNodeDiag('error', 'E_MISSING_FIELD', `Scene "${sceneId}" text.${key} (counter) is missing required "format".`, mod.filePath, specExpr);
              ok = false;
              continue;
            }
            const fmtExpr = unwrapExpression(getPropExpr(fmtProp));
            let prefix: LocalizedValue | undefined;
            let suffix: LocalizedValue | undefined;
            let decimals: number | undefined;
            let grouping: boolean | undefined;
            let extraChars: string | undefined;

            if (ts.isObjectLiteralExpression(fmtExpr)) {
              const pProp = findObjectProperty(fmtExpr, 'prefix');
              if (pProp) {
                const lv = parseLocalizedValue(mod, getPropExpr(pProp), `scene "${sceneId}".text.${key}.format.prefix`);
                if (!lv) ok = false;
                else prefix = lv;
              }
              const sProp = findObjectProperty(fmtExpr, 'suffix');
              if (sProp) {
                const lv = parseLocalizedValue(mod, getPropExpr(sProp), `scene "${sceneId}".text.${key}.format.suffix`);
                if (!lv) ok = false;
                else suffix = lv;
              }
              const dProp = findObjectProperty(fmtExpr, 'decimals');
              if (dProp) {
                const dr = evalExpr(mod, getPropExpr(dProp));
                if (!dr.ok || typeof dr.value !== 'number') {
                  pushNodeDiag('error', 'E_DYNAMIC_EXPR', `counter.format.decimals must be a static number.`, dr.ok ? mod.filePath : dr.filePath, dr.ok ? dProp : dr.node);
                  ok = false;
                } else decimals = dr.value;
              }
              const gProp = findObjectProperty(fmtExpr, 'grouping');
              if (gProp) {
                const gr = evalExpr(mod, getPropExpr(gProp));
                if (!gr.ok || typeof gr.value !== 'boolean') {
                  pushNodeDiag('error', 'E_DYNAMIC_EXPR', `counter.format.grouping must be a static boolean.`, gr.ok ? mod.filePath : gr.filePath, gr.ok ? gProp : gr.node);
                  ok = false;
                } else grouping = gr.value;
              }
              const eProp = findObjectProperty(fmtExpr, 'extraChars');
              if (eProp) {
                const er = evalExpr(mod, getPropExpr(eProp));
                if (!er.ok || typeof er.value !== 'string') {
                  pushNodeDiag('error', 'E_DYNAMIC_EXPR', `counter.format.extraChars must be a static string.`, er.ok ? mod.filePath : er.filePath, er.ok ? eProp : er.node);
                  ok = false;
                } else extraChars = er.value;
              }
            } else {
              const folded = evalExpr(mod, fmtExpr);
              if (!folded.ok || !isPlainObject(folded.value)) {
                pushNodeDiag('error', 'E_DYNAMIC_EXPR', `Scene "${sceneId}".text.${key}.format must be a static object.`, folded.ok ? mod.filePath : folded.filePath, folded.ok ? fmtExpr : folded.node);
                ok = false;
                continue;
              }
              const pv = folded.value['prefix'];
              if (typeof pv === 'string') prefix = { plain: pv, zh: pv, en: pv, all: [pv] };
              else if (isPlainObject(pv)) prefix = { zh: String(pv['zh'] ?? ''), en: String(pv['en'] ?? ''), all: Object.values(pv).filter((x): x is string => typeof x === 'string') };
              const sv = folded.value['suffix'];
              if (typeof sv === 'string') suffix = { plain: sv, zh: sv, en: sv, all: [sv] };
              else if (isPlainObject(sv)) suffix = { zh: String(sv['zh'] ?? ''), en: String(sv['en'] ?? ''), all: Object.values(sv).filter((x): x is string => typeof x === 'string') };
              if (typeof folded.value['decimals'] === 'number') decimals = folded.value['decimals'];
              if (typeof folded.value['grouping'] === 'boolean') grouping = folded.value['grouping'];
              if (typeof folded.value['extraChars'] === 'string') extraChars = folded.value['extraChars'];
            }

            textSpecs[key] = {
              id: key,
              kind: 'counter',
              format: { prefix, suffix, decimals, grouping, extraChars },
              style,
              animate,
              file: mod.filePath,
              line: specLc.line,
              col: specLc.col,
            };
          } else {
            pushNodeDiag('error', 'E_INVALID_FIELD', `Unknown text spec kind "${kind}" in scene "${sceneId}".text.${key}.`, mod.filePath, getPropExpr(kindProp));
            ok = false;
          }
        }
      }
    }

    // beats (resolve effective property across trailing spreads + flatten nested array spreads!)
    const beats: ExtractedBeat[] = [];
    const beatsEff = resolveEffectiveProperty(mod, obj, 'beats');
    if (!beatsEff) {
      pushNodeDiag('error', 'E_MISSING_FIELD', `Scene "${sceneId || '<unknown>'}" is missing required field "beats".`, mod.filePath, obj);
      ok = false;
    } else {
      const flatBeats = flattenArrayLiteralElements(beatsEff.mod, beatsEff.expr, `Scene "${sceneId}".beats`);
      if (!flatBeats.ok) ok = false;
      if (flatBeats.ok && flatBeats.items.length === 0) {
        pushNodeDiag('error', 'E_MISSING_FIELD', `Scene "${sceneId}" must declare at least one beat.`, beatsEff.mod.filePath, beatsEff.expr);
        ok = false;
      } else {
        const seenBeatIds = new Set<string>();
        for (const item of flatBeats.items) {
          const bMod = item.mod;
          const beatTarget = resolveObjectLiteralExpr(bMod, item.expr);
          if (!beatTarget) {
            pushNodeDiag('error', 'E_DYNAMIC_EXPR', `Each beat in scene "${sceneId}" must be a static object literal.`, bMod.filePath, item.expr);
            ok = false;
            continue;
          }
          const beatObjMod = beatTarget.mod;
          const beatExpr = beatTarget.obj;
          const bFlat = flattenObjectLiteralProps(beatObjMod, beatExpr, `scene "${sceneId}".beat`);
          if (bFlat.hadError) ok = false;
          const bLc = getLineCol(beatObjMod.sourceFile, beatExpr);
          const bIdEntry = bFlat.entries.get('id');
          if (!bIdEntry) {
            pushNodeDiag('error', 'E_MISSING_FIELD', `Beat in scene "${sceneId}" is missing required "id".`, beatObjMod.filePath, beatExpr);
            ok = false;
            continue;
          }
          const bIdRes = evalExpr(bIdEntry.mod, bIdEntry.expr);
          if (!bIdRes.ok || typeof bIdRes.value !== 'string' || !bIdRes.value.trim()) {
            pushNodeDiag(
              'error',
              bIdRes.ok ? 'E_INVALID_FIELD' : 'E_DYNAMIC_EXPR',
              `Beat "id" in scene "${sceneId}" must be a non-empty static string.`,
              bIdRes.ok ? bIdEntry.mod.filePath : bIdRes.filePath,
              bIdRes.ok ? bIdEntry.node : bIdRes.node,
            );
            ok = false;
            continue;
          }
          const beatId = bIdRes.value.trim();
          if (seenBeatIds.has(beatId)) {
            pushNodeDiag(
              'error',
              'E_DUPLICATE_BEAT_ID',
              `Duplicate beat id "${beatId}" in scene "${sceneId}".`,
              bIdEntry.mod.filePath,
              bIdEntry.node,
            );
            ok = false;
            continue;
          }
          seenBeatIds.add(beatId);

          const beat: ExtractedBeat = {
            id: beatId,
            file: beatObjMod.filePath,
            line: bLc.line,
            col: bLc.col,
          };

          for (const numField of ['enterTicks', 'enterSec', 'holdTicks', 'holdSec', 'delayTicks'] as const) {
            const entry = bFlat.entries.get(numField);
            if (entry) {
              const r = evalExpr(entry.mod, entry.expr);
              if (r.ok && typeof r.value === 'number' && Number.isFinite(r.value)) {
                if (r.value < 0) {
                  pushNodeDiag(
                    'error',
                    'E_INVALID_FIELD',
                    `Beat "${beatId}".${numField} must be non-negative (got ${r.value}).`,
                    entry.mod.filePath,
                    entry.node,
                  );
                  ok = false;
                } else if ((numField === 'enterTicks' || numField === 'holdTicks' || numField === 'delayTicks') && !Number.isSafeInteger(r.value)) {
                  pushNodeDiag(
                    'error',
                    'E_INVALID_FIELD',
                    `Beat "${beatId}".${numField} must be a safe integer tick count (got ${r.value}).`,
                    entry.mod.filePath,
                    entry.node,
                  );
                  ok = false;
                } else if (numField === 'enterSec' || numField === 'holdSec') {
                  const ticks = Math.round(r.value * TICKS_PER_SECOND);
                  if (!Number.isFinite(ticks) || !Number.isSafeInteger(ticks) || ticks < 0) {
                    pushNodeDiag(
                      'error',
                      'E_INVALID_BEAT_DURATION',
                      `Beat "${beatId}".${numField} overflows safe integer tick count (got ${r.value}s -> ${ticks} ticks).`,
                      entry.mod.filePath,
                      entry.node,
                    );
                    ok = false;
                  } else {
                    beat[numField] = r.value;
                  }
                } else {
                  beat[numField] = r.value;
                }
              } else {
                pushNodeDiag(
                  'error',
                  'E_DYNAMIC_EXPR',
                  `Beat "${beatId}".${numField} must be a static finite number.`,
                  r.ok ? entry.mod.filePath : r.filePath,
                  r.ok ? entry.node : r.node,
                );
                ok = false;
              }
            }
          }

          if (beat.enterTicks === undefined && beat.enterSec === undefined) {
            pushNodeDiag(
              'error',
              'E_MISSING_FIELD',
              `Beat "${beatId}" in scene "${sceneId}" is missing required "enterTicks" (or "enterSec").`,
              beatObjMod.filePath,
              beatExpr,
            );
            ok = false;
          }
          if (beat.holdTicks === undefined && beat.holdSec === undefined) {
            pushNodeDiag(
              'error',
              'E_MISSING_FIELD',
              `Beat "${beatId}" in scene "${sceneId}" is missing required "holdTicks" (or "holdSec").`,
              beatObjMod.filePath,
              beatExpr,
            );
            ok = false;
          }

          const pageEntry = bFlat.entries.get('page');
          if (pageEntry) {
            const pr = evalExpr(pageEntry.mod, pageEntry.expr);
            if (pr.ok && (typeof pr.value === 'string' || typeof pr.value === 'number')) {
              beat.page = String(pr.value);
            } else {
              pushNodeDiag(
                'error',
                'E_DYNAMIC_EXPR',
                `Beat "${beatId}".page must be a static string.`,
                pr.ok ? pageEntry.mod.filePath : pr.filePath,
                pr.ok ? pageEntry.node : pr.node,
              );
              ok = false;
            }
          }

          const notesEntry = bFlat.entries.get('notes');
          if (notesEntry) {
            const lv = parseLocalizedValue(notesEntry.mod, notesEntry.expr, `scene "${sceneId}".beat "${beatId}".notes`);
            if (lv) beat.notes = lv;
            else ok = false;
          }

          beats.push(beat);
        }
      }
    }

    // Validate scene.audio[] cues using recursive static array/object resolution
    const audioProp = resolveEffectiveProperty(mod, obj, 'audio');
    if (audioProp) {
      const flatAudio = flattenArrayLiteralElements(audioProp.mod, audioProp.expr, `Scene "${sceneId}".audio`);
      if (!flatAudio.ok) {
        ok = false;
      } else {
        const beatIdSet = new Set(beats.map((b) => b.id));
        const seenCueIds = new Set<string>();
        for (const item of flatAudio.items) {
          const cueTarget = resolveObjectLiteralExpr(item.mod, item.expr);
          if (!cueTarget) {
            pushNodeDiag(
              'error',
              'E_DYNAMIC_EXPR',
              `Audio cue in scene "${sceneId}" must be a static object literal.`,
              item.mod.filePath,
              item.expr,
            );
            ok = false;
            continue;
          }
          const cFlat = flattenObjectLiteralProps(cueTarget.mod, cueTarget.obj, `scene "${sceneId}".audio cue`);
          if (cFlat.hadError) ok = false;

          // Validate cue.id (required non-empty unique static string)
          const idEntry = cFlat.entries.get('id');
          if (idEntry) {
            const idRes = evalExpr(idEntry.mod, idEntry.expr);
            if (!idRes.ok || typeof idRes.value !== 'string' || !idRes.value.trim()) {
              pushNodeDiag(
                'error',
                idRes.ok ? 'E_INVALID_AUDIO_CUE' : 'E_DYNAMIC_EXPR',
                `Audio cue "id" in scene "${sceneId}" must be a non-empty static string.`,
                idRes.ok ? idEntry.mod.filePath : idRes.filePath,
                idRes.ok ? idEntry.node : idRes.node,
              );
              ok = false;
            } else {
              const cid = idRes.value.trim();
              if (seenCueIds.has(cid)) {
                pushNodeDiag(
                  'error',
                  'E_DUPLICATE_AUDIO_CUE_ID',
                  `Duplicate audio cue id "${cid}" in scene "${sceneId}".`,
                  idEntry.mod.filePath,
                  idEntry.node,
                );
                ok = false;
              } else {
                seenCueIds.add(cid);
              }
            }
          } else {
            pushNodeDiag(
              'error',
              'E_INVALID_AUDIO_CUE',
              `Audio cue in scene "${sceneId}" is missing required "id".`,
              cueTarget.mod.filePath,
              cueTarget.obj,
            );
            ok = false;
          }

          const kindEntry = cFlat.entries.get('kind');
          const instEntry = cFlat.entries.get('instrument');
          const trigEntry = cFlat.entries.get('trigger');
          const bIdEntry = cFlat.entries.get('beatId');
          const kindRes = kindEntry ? evalExpr(kindEntry.mod, kindEntry.expr) : null;
          const instRes = instEntry ? evalExpr(instEntry.mod, instEntry.expr) : null;
          const kindVal = kindRes && kindRes.ok && typeof kindRes.value === 'string' ? kindRes.value : null;
          const instVal = instRes && instRes.ok && typeof instRes.value === 'string' ? instRes.value : null;

          if (!kindVal || (kindVal !== 'foley' && kindVal !== 'synth' && kindVal !== 'bed')) {
            pushNodeDiag(
              'error',
              'E_INVALID_AUDIO_CUE',
              `Invalid audio cue kind "${String(kindVal ?? '<missing>')}" in scene "${sceneId}". Expected "foley", "synth", or "bed".`,
              kindEntry?.mod.filePath ?? cueTarget.mod.filePath,
              kindEntry?.node ?? cueTarget.obj,
            );
            ok = false;
          } else if (instVal) {
            const validSet =
              kindVal === 'foley'
                ? BUILTIN_FOLEY_IDS
                : kindVal === 'synth'
                  ? BUILTIN_SYNTH_IDS
                  : BUILTIN_BED_IDS;
            if (!validSet.has(instVal)) {
              pushNodeDiag(
                'error',
                'E_INVALID_AUDIO_CUE',
                `Unknown ${kindVal} instrument "${instVal}" in scene "${sceneId}". Valid: ${Array.from(validSet).join(', ')}.`,
                instEntry?.mod.filePath ?? cueTarget.mod.filePath,
                instEntry?.node ?? cueTarget.obj,
              );
              ok = false;
            }
          } else {
            pushNodeDiag(
              'error',
              'E_INVALID_AUDIO_CUE',
              `Audio cue in scene "${sceneId}" is missing a valid static "instrument" string.`,
              instEntry?.mod.filePath ?? cueTarget.mod.filePath,
              instEntry?.node ?? cueTarget.obj,
            );
            ok = false;
          }

          if (trigEntry) {
            const trRes = evalExpr(trigEntry.mod, trigEntry.expr);
            if (!trRes.ok || typeof trRes.value !== 'string' || !VALID_AUDIO_TRIGGERS.has(trRes.value)) {
              pushNodeDiag(
                'error',
                'E_INVALID_AUDIO_CUE',
                `Invalid audio trigger "${trRes.ok ? String(trRes.value) : '<dynamic>'}" in scene "${sceneId}". Expected "beat", "transition", or "scene".`,
                trigEntry.mod.filePath,
                trigEntry.node,
              );
              ok = false;
            }
          }

          if (bIdEntry) {
            const br = evalExpr(bIdEntry.mod, bIdEntry.expr);
            if (!br.ok || typeof br.value !== 'string' || !br.value.trim()) {
              pushNodeDiag(
                'error',
                br.ok ? 'E_INVALID_AUDIO_CUE' : 'E_DYNAMIC_EXPR',
                `Audio cue "beatId" in scene "${sceneId}" must be a non-empty static string.`,
                br.ok ? bIdEntry.mod.filePath : br.filePath,
                br.ok ? bIdEntry.node : br.node,
              );
              ok = false;
            } else if (beats.length > 0 && !beatIdSet.has(br.value)) {
              pushNodeDiag(
                'error',
                'E_INVALID_AUDIO_CUE',
                `Audio cue in scene "${sceneId}" references unknown beatId "${br.value}". Available beats: ${Array.from(beatIdSet).join(', ')}.`,
                bIdEntry.mod.filePath,
                bIdEntry.node,
              );
              ok = false;
            }
          }

          const burstEntry = cFlat.entries.get('burst');
          if (burstEntry) {
            const burstRes = evalExpr(burstEntry.mod, burstEntry.expr);
            if (!burstRes.ok || !isPlainObject(burstRes.value)) {
              pushNodeDiag(
                'error',
                burstRes.ok ? 'E_INVALID_AUDIO_CUE' : 'E_DYNAMIC_EXPR',
                `Audio cue "burst" in scene "${sceneId}" must be a static object { count, intervalSec, ... }.`,
                burstRes.ok ? burstEntry.mod.filePath : burstRes.filePath,
                burstRes.ok ? burstEntry.node : burstRes.node,
              );
              ok = false;
            } else {
              const cnt = burstRes.value['count'];
              const iv = burstRes.value['intervalSec'];
              if (typeof cnt !== 'number' || !Number.isInteger(cnt) || cnt < 1 || cnt > 24) {
                pushNodeDiag(
                  'error',
                  'E_INVALID_AUDIO_CUE',
                  `Audio cue "burst.count" in scene "${sceneId}" must be an integer between 1 and 24 (got ${String(cnt)}).`,
                  burstEntry.mod.filePath,
                  burstEntry.node,
                );
                ok = false;
              }
              if (typeof iv !== 'number' || !Number.isFinite(iv) || iv < 0) {
                pushNodeDiag(
                  'error',
                  'E_INVALID_AUDIO_CUE',
                  `Audio cue "burst.intervalSec" in scene "${sceneId}" must be a non-negative finite number (got ${String(iv)}).`,
                  burstEntry.mod.filePath,
                  burstEntry.node,
                );
                ok = false;
              }
              for (const optNum of ['gainDecay', 'pitchSpreadCents', 'convergeToWhooshBelowSec'] as const) {
                const v = burstRes.value[optNum];
                if (v !== undefined && (typeof v !== 'number' || !Number.isFinite(v))) {
                  pushNodeDiag(
                    'error',
                    'E_INVALID_AUDIO_CUE',
                    `Audio cue "burst.${optNum}" in scene "${sceneId}" must be a finite number.`,
                    burstEntry.mod.filePath,
                    burstEntry.node,
                  );
                  ok = false;
                }
              }
            }
          }
        }
      }
    }

    if (!ok && !sceneId) return null;
    return {
      id: sceneId,
      file: mod.filePath,
      line: lc.line,
      col: lc.col,
      title,
      exit,
      hud,
      text: textSpecs,
      beats,
    };
  }

  function extractSceneFromRef(
    mod: ParsedModule,
    refExpr: ts.Expression,
    validTransitions: Set<string>,
  ): ExtractedScene | null {
    const inner = unwrapExpression(refExpr);

    if (isCallTo(inner, new Set(['defineScene']))) {
      const arg0 = inner.arguments[0];
      if (!arg0) {
        pushNodeDiag('error', 'E_MISSING_FIELD', 'defineScene() requires a config object argument.', mod.filePath, inner);
        return null;
      }
      const cfg = unwrapExpression(arg0);
      if (!ts.isObjectLiteralExpression(cfg)) {
        // Resolve const config reference
        if (ts.isIdentifier(cfg)) {
          const resolved = resolveLocalSymbolExpr(mod, cfg.text);
          if (resolved && ts.isObjectLiteralExpression(unwrapExpression(resolved.expr))) {
            return extractSceneFromObject(
              resolved.mod,
              unwrapExpression(resolved.expr) as ts.ObjectLiteralExpression,
              validTransitions,
            );
          }
        }
        pushNodeDiag('error', 'E_DYNAMIC_EXPR', 'defineScene() config must be an object literal or const object.', mod.filePath, arg0);
        return null;
      }
      return extractSceneFromObject(mod, cfg, validTransitions);
    }

    // Inline scene object literal
    if (ts.isObjectLiteralExpression(inner)) {
      return extractSceneFromObject(mod, inner, validTransitions);
    }

    // Identifier referencing imported or local scene
    if (ts.isIdentifier(inner)) {
      const resolved = resolveLocalSymbolExpr(mod, inner.text);
      if (!resolved) {
        pushNodeDiag(
          'error',
          'E_SCENE_RESOLVE',
          `Could not statically resolve scene identifier "${inner.text}".`,
          mod.filePath,
          inner,
        );
        return null;
      }
      return extractSceneFromRef(resolved.mod, resolved.expr, validTransitions);
    }

    pushNodeDiag(
      'error',
      'E_SCENE_RESOLVE',
      `Unsupported scene entry expression (${ts.SyntaxKind[inner.kind]}) in deck.scenes.`,
      mod.filePath,
      inner,
    );
    return null;
  }

  // Locate `export default defineDeck({ ... })` in deck.ts
  const deckMod = parseModule(absDeckPath);
  if (!deckMod) {
    return {
      deck: null,
      diagnostics,
      watchedFiles: Array.from(watchedSet).sort(),
      voiceGlyphs: { display: '', body: '', mono: '' },
      voiceStrings: { display: [], body: [], mono: [] },
      hasErrors: true,
    };
  }

  let deckExpr: ts.Expression | null = null;
  let deckExprMod: ParsedModule = deckMod;

  if (deckMod.defaultExport) {
    if (deckMod.defaultExport.kind === 'inline') {
      deckExpr = deckMod.defaultExport.expr;
    } else {
      const resolved = resolveLocalSymbolExpr(deckMod, deckMod.defaultExport.name);
      if (resolved) {
        deckExprMod = resolved.mod;
        deckExpr = resolved.expr;
      }
    }
  }

  if (!deckExpr) {
    pushDiag('error', 'E_DECK_MISSING', 'Deck entry must have a default export calling defineDeck({...}).', absDeckPath, 1, 1);
    return {
      deck: null,
      diagnostics,
      watchedFiles: Array.from(watchedSet).sort(),
      voiceGlyphs: { display: '', body: '', mono: '' },
      voiceStrings: { display: [], body: [], mono: [] },
      hasErrors: true,
    };
  }

  const deckInner = unwrapExpression(deckExpr);
  let deckObj: ts.ObjectLiteralExpression | null = null;
  if (isCallTo(deckInner, new Set(['defineDeck'])) && deckInner.arguments[0]) {
    const arg0 = unwrapExpression(deckInner.arguments[0]);
    if (ts.isObjectLiteralExpression(arg0)) deckObj = arg0;
  } else if (ts.isObjectLiteralExpression(deckInner)) {
    deckObj = deckInner;
  }

  if (!deckObj) {
    pushNodeDiag('error', 'E_DECK_MISSING', 'Default export must be defineDeck({ ... }) with an object literal.', deckExprMod.filePath, deckInner);
    return {
      deck: null,
      diagnostics,
      watchedFiles: Array.from(watchedSet).sort(),
      voiceGlyphs: { display: '', body: '', mono: '' },
      voiceStrings: { display: [], body: [], mono: [] },
      hasErrors: true,
    };
  }

  // Extract deck metadata
  if (warnOrErrorNonStaticSpreads(deckExprMod, deckObj, 'defineDeck()')) {
    // diagnostic already recorded
  }
  let deckId = '';
  const deckIdProp = findObjectProperty(deckObj, 'id');
  if (!deckIdProp) {
    pushNodeDiag('error', 'E_MISSING_FIELD', 'defineDeck() is missing required field "id".', deckExprMod.filePath, deckObj);
  } else {
    const idRes = evalExpr(deckExprMod, getPropExpr(deckIdProp));
    if (!idRes.ok || typeof idRes.value !== 'string' || !idRes.value.trim()) {
      pushNodeDiag(
        'error',
        idRes.ok ? 'E_INVALID_FIELD' : 'E_DYNAMIC_EXPR',
        'Deck "id" must be a non-empty static string.',
        idRes.ok ? deckExprMod.filePath : idRes.filePath,
        idRes.ok ? deckIdProp : idRes.node,
      );
    } else {
      deckId = idRes.value.trim();
    }
  }

  let deckTitle: LocalizedValue = { plain: 'ChangePPT Deck', zh: 'ChangePPT Deck', en: 'ChangePPT Deck', all: ['ChangePPT Deck'] };
  const deckTitleProp = findObjectProperty(deckObj, 'title');
  if (!deckTitleProp) {
    pushNodeDiag('error', 'E_MISSING_FIELD', 'defineDeck() is missing required field "title".', deckExprMod.filePath, deckObj);
  } else {
    const parsed = parseLocalizedValue(deckExprMod, getPropExpr(deckTitleProp), 'deck.title');
    if (parsed) deckTitle = parsed;
  }

  let defaultLocale: 'zh' | 'en' = 'zh';
  const defLocProp = findObjectProperty(deckObj, 'defaultLocale');
  if (defLocProp) {
    const res = evalExpr(deckExprMod, getPropExpr(defLocProp));
    if (res.ok && typeof res.value === 'string' && VALID_LOCALES.has(res.value)) {
      defaultLocale = res.value as 'zh' | 'en';
    }
  }

  let locales: Array<'zh' | 'en'> = ['zh', 'en'];
  const localesProp = findObjectProperty(deckObj, 'locales');
  if (localesProp) {
    const res = evalExpr(deckExprMod, getPropExpr(localesProp));
    if (res.ok && Array.isArray(res.value)) {
      const filtered = res.value.filter((v): v is 'zh' | 'en' => typeof v === 'string' && VALID_LOCALES.has(v));
      if (filtered.length > 0) locales = filtered;
    }
  }

  let quality: 'high' | 'balanced' | 'lean' | undefined;
  const qualityProp = findObjectProperty(deckObj, 'quality');
  if (qualityProp) {
    const res = evalExpr(deckExprMod, getPropExpr(qualityProp));
    if (res.ok && typeof res.value === 'string' && VALID_QUALITIES.has(res.value)) {
      quality = res.value as 'high' | 'balanced' | 'lean';
    }
  }

  const fonts: Partial<Record<FontVoice, string>> = {};
  const fontsProp = findObjectProperty(deckObj, 'fonts');
  if (fontsProp) {
    const res = evalExpr(deckExprMod, getPropExpr(fontsProp));
    if (res.ok && isPlainObject(res.value)) {
      for (const v of ['display', 'body', 'mono'] as const) {
        if (typeof res.value[v] === 'string' && res.value[v]) {
          fonts[v] = res.value[v];
        }
      }
    }
  }

  // Gather custom transitions registered in deck.transitions
  const validTransitions = new Set<string>(BUILTIN_TRANSITIONS);
  const customTransitions: string[] = [];
  const transitionsProp = findObjectProperty(deckObj, 'transitions');
  if (transitionsProp) {
    const trExpr = unwrapExpression(getPropExpr(transitionsProp));
    if (ts.isObjectLiteralExpression(trExpr)) {
      for (const prop of trExpr.properties) {
        if (ts.isPropertyAssignment(prop) || ts.isShorthandPropertyAssignment(prop)) {
          const k = getPropertyKeyName(prop.name, (e) => evalExpr(deckExprMod, e));
          if (k.ok) {
            validTransitions.add(k.key);
            if (!BUILTIN_TRANSITIONS.has(k.key)) customTransitions.push(k.key);
          }
        }
      }
    }
  }

  // Extract scenes[] in exact declared order (supporting array spreads & static identifiers)
  const scenes: ExtractedScene[] = [];
  const scenesProp = findObjectProperty(deckObj, 'scenes');
  if (!scenesProp) {
    pushNodeDiag('error', 'E_MISSING_FIELD', 'defineDeck() is missing required field "scenes".', deckExprMod.filePath, deckObj);
  } else {
    const flatScenes = flattenArrayLiteralElements(deckExprMod, getPropExpr(scenesProp), 'deck.scenes');
    if (flatScenes.ok && flatScenes.items.length === 0) {
      pushNodeDiag('error', 'E_MISSING_FIELD', 'deck.scenes must include at least one scene.', deckExprMod.filePath, getPropExpr(scenesProp));
    } else if (flatScenes.items.length > 0) {
      const seenSceneIds = new Map<string, { file: string; line: number; col: number }>();
      for (const item of flatScenes.items) {
        const scene = extractSceneFromRef(item.mod, item.expr, validTransitions);
        if (!scene) continue;
        if (scene.id) {
          const prev = seenSceneIds.get(scene.id);
          if (prev) {
            const refLc = getLineCol(item.mod.sourceFile, item.expr);
            pushDiag(
              'error',
              'E_DUPLICATE_SCENE_ID',
              `Duplicate scene id "${scene.id}" (previously declared at ${path.basename(prev.file)}:${prev.line}:${prev.col}).`,
              item.mod.filePath,
              refLc.line,
              refLc.col,
            );
            continue;
          }
          seenSceneIds.set(scene.id, { file: scene.file, line: scene.line, col: scene.col });
        }
        scenes.push(scene);
      }
    }
  }

  // Build closed per-voice character sets
  const voiceStrings: Record<FontVoice, string[]> = {
    display: [],
    body: [HUD_CORE_STRINGS],
    mono: [HUD_CORE_STRINGS, COUNTER_BASE_CHARS],
  };

  // Deck & scene titles (shown in overview / presenter window / notes)
  for (const s of deckTitle.all) {
    voiceStrings.display.push(s);
    voiceStrings.body.push(s);
  }
  for (const scene of scenes) {
    for (const s of scene.title.all) {
      voiceStrings.display.push(s);
      voiceStrings.body.push(s);
    }
    for (const beat of scene.beats) {
      if (beat.page) voiceStrings.mono.push(beat.page);
      if (beat.notes) voiceStrings.body.push(...beat.notes.all);
    }
    for (const spec of Object.values(scene.text)) {
      const bucket = voiceStrings[spec.style.voice];
      if (spec.kind === 'copy') {
        bucket.push(...spec.value.all);
      } else if (spec.kind === 'variants') {
        for (const v of Object.values(spec.values)) {
          bucket.push(...v.all);
        }
      } else if (spec.kind === 'counter') {
        bucket.push(COUNTER_BASE_CHARS);
        if (spec.format.prefix) bucket.push(...spec.format.prefix.all);
        if (spec.format.suffix) bucket.push(...spec.format.suffix.all);
        if (spec.format.extraChars) bucket.push(spec.format.extraChars);
      }
    }
  }

  // Union any non-ASCII/CJK characters used inside mono strings into body font closure
  // so runtime fallback `"ChangePPT-Mono", "ChangePPT-Body"` never hits tofu/system fonts!
  for (const s of voiceStrings.mono) {
    let nonAscii = '';
    for (const ch of s) {
      if ((ch.codePointAt(0) ?? 0) > 0x7f) nonAscii += ch;
    }
    if (nonAscii) voiceStrings.body.push(nonAscii);
  }

  // If any scene imports/calls createCorporateTakeover (including aliased imports),
  // include its built-in template copy AND statically extract any custom string options
  // (including function-local `const` bindings inside mount(ctx)) into the glyph closure!
  const collectStaticStrings = (val: unknown, out: string[]) => {
    if (typeof val === 'string') {
      out.push(val);
    } else if (Array.isArray(val)) {
      for (const item of val) collectStaticStrings(item, out);
    } else if (isPlainObject(val)) {
      for (const v of Object.values(val)) collectStaticStrings(v, out);
    }
  };
  const collectDirectConstDecls = (statements: ts.NodeArray<ts.Statement>, target: Map<string, ts.Expression>) => {
    for (const stmt of statements) {
      if (ts.isVariableStatement(stmt) && (stmt.declarationList.flags & ts.NodeFlags.Const) !== 0) {
        for (const decl of stmt.declarationList.declarations) {
          if (ts.isIdentifier(decl.name) && decl.initializer) {
            target.set(decl.name.text, decl.initializer);
          }
        }
      }
    }
  };
  let usesCorporateTakeover = false;
  for (const mod of moduleCache.values()) {
    const takeoverNames = new Set<string>(['createCorporateTakeover']);
    const takeoverNamespaces = new Set<string>();
    for (const [localName, imp] of mod.imports) {
      if (!imp.isNamespace && imp.importedName === 'createCorporateTakeover') {
        takeoverNames.add(localName);
      } else if (imp.isNamespace && imp.specifier.includes('corporate-takeover')) {
        takeoverNamespaces.add(localName);
      }
    }
    const isTakeoverCall = (expr: ts.Expression): boolean => {
      const callee = unwrapExpression(expr);
      if (ts.isIdentifier(callee)) return takeoverNames.has(callee.text);
      if (ts.isPropertyAccessExpression(callee) && callee.name.text === 'createCorporateTakeover') {
        const obj = unwrapExpression(callee.expression);
        if (ts.isIdentifier(obj) && takeoverNamespaces.has(obj.text)) return true;
        return callee.name.text === 'createCorporateTakeover';
      }
      return false;
    };
    const visitWithScope = (node: ts.Node, scope: Map<string, ts.Expression>) => {
      let nextScope = scope;
      if (ts.isBlock(node)) {
        nextScope = new Map(scope);
        collectDirectConstDecls(node.statements, nextScope);
      } else if (ts.isSourceFile(node)) {
        nextScope = new Map(scope);
        collectDirectConstDecls(node.statements, nextScope);
      }
      if (ts.isNewExpression(node)) {
        const expr = unwrapExpression(node.expression);
        const isGridHelper =
          (ts.isIdentifier(expr) && expr.text === 'GridHelper') ||
          (ts.isPropertyAccessExpression(expr) && expr.name.text === 'GridHelper');
        if (isGridHelper) {
          pushNodeDiag(
            'warning',
            'W_RAW_GRID_HELPER',
            'Avoid raw THREE.GridHelper (default wireframe 3D look); use createPhysicalGround() from @changeppt/core instead.',
            mod.filePath,
            node,
          );
        }
      }
      if (ts.isCallExpression(node) && isTakeoverCall(node.expression)) {
        usesCorporateTakeover = true;
        const optArg = node.arguments[1];
        if (optArg) {
          const ev = evalExpr(mod, optArg, new Set(), nextScope);
          if (ev.ok && isPlainObject(ev.value)) {
            const customStrings: string[] = [];
            for (const [k, v] of Object.entries(ev.value)) {
              if (k !== 'accentColor') collectStaticStrings(v, customStrings);
            }
            if (customStrings.length > 0) {
              voiceStrings.display.push(...customStrings);
              voiceStrings.body.push(...customStrings);
            }
          }
        }
      }
      ts.forEachChild(node, (child) => visitWithScope(child, nextScope));
    };
    visitWithScope(mod.sourceFile, new Map());
  }
  if (!usesCorporateTakeover) {
    for (const file of watchedSet) {
      try {
        const content = fs.readFileSync(file, 'utf8');
        if (content.includes('corporate-takeover') || content.includes('createCorporateTakeover')) {
          usesCorporateTakeover = true;
          break;
        }
      } catch {
        // ignore unreadable transient files
      }
    }
  }
  if (usesCorporateTakeover) {
    voiceStrings.body.push(CORPORATE_TAKEOVER_TEMPLATE_CHARS);
    voiceStrings.display.push(CORPORATE_TAKEOVER_TEMPLATE_CHARS);
  }

  // Include shared ASCII punctuation safety net in display & body
  const punctuationSafety = ' !"$%&\'()*+,-./0123456789:;<=>?@[]^_`{|}~·—–…°∞×÷±→←↑↓•、，。；：？！（）《》【】「」『』“”‘’¥$';
  voiceStrings.display.push(punctuationSafety);
  voiceStrings.body.push(punctuationSafety);

  const voiceGlyphs: Record<FontVoice, string> = {
    display: sortUniqueChars(voiceStrings.display),
    body: sortUniqueChars(voiceStrings.body),
    mono: sortUniqueChars(voiceStrings.mono),
  };

  const hasErrors = diagnostics.some((d) => d.severity === 'error');
  const deck: ExtractedDeck = {
    id: deckId,
    file: absDeckPath,
    title: deckTitle,
    defaultLocale,
    locales,
    quality,
    fonts,
    customTransitions: customTransitions.sort(),
    scenes,
  };

  return {
    deck: hasErrors && !deck.id ? null : deck,
    diagnostics,
    watchedFiles: Array.from(watchedSet).sort(),
    voiceGlyphs,
    voiceStrings,
    hasErrors,
  };
}
