import type {
  CounterFormatSpec,
  DeckDef,
  Locale,
  SceneContext,
  SceneDef,
  SceneInstance,
  TextSpec,
  TextValueInput,
} from './types.js';

export function defineScene<TText extends Record<string, TextSpec>>(
  config: Omit<SceneDef<TText>, 'mount'>,
  mount: (ctx: SceneContext<TText>) => SceneInstance,
): SceneDef<TText> {
  if (!config.id || typeof config.id !== 'string') {
    throw new Error('defineScene requires a non-empty string id.');
  }
  if (!config.beats || config.beats.length === 0) {
    throw new Error(`Scene "${config.id}" must declare at least one beat.`);
  }
  return {
    ...config,
    mount,
  };
}

export function defineDeck(deck: DeckDef): DeckDef {
  if (!deck.id || typeof deck.id !== 'string') {
    throw new Error('defineDeck requires a non-empty string id.');
  }
  if (!deck.scenes || deck.scenes.length === 0) {
    throw new Error(`Deck "${deck.id}" must include at least one scene.`);
  }
  const seen = new Set<string>();
  for (const scene of deck.scenes) {
    if (seen.has(scene.id)) {
      throw new Error(`Duplicate scene id "${scene.id}" in deck "${deck.id}".`);
    }
    seen.add(scene.id);
  }
  return deck;
}

export function resolveLocaleText(value: TextValueInput | undefined, locale: Locale): string {
  if (value === undefined) return '';
  if (typeof value === 'string') return value;
  return value[locale] ?? value.zh ?? value.en ?? '';
}

export function formatCounterValue(
  value: number,
  format: CounterFormatSpec,
  locale: Locale,
): string {
  const decimals = Math.max(0, Math.min(8, format.decimals ?? 0));
  const safeVal = Number.isFinite(value) ? value : 0;
  let numStr = safeVal.toFixed(decimals);
  if (format.grouping) {
    const parts = numStr.split('.');
    const intPart = (parts[0] ?? '0').replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    numStr = parts.length > 1 ? `${intPart}.${parts[1]}` : intPart;
  }
  const prefix = resolveLocaleText(format.prefix, locale);
  const suffix = resolveLocaleText(format.suffix, locale);
  return `${prefix}${numStr}${suffix}`;
}

export function getTextSpecStrings(spec: TextSpec, locale: Locale): string[] {
  switch (spec.kind) {
    case 'copy':
      return [resolveLocaleText(spec.value, locale)];
    case 'variants':
      return Object.values(spec.values).map((v) => resolveLocaleText(v, locale));
    case 'counter': {
      const p = resolveLocaleText(spec.format.prefix, locale);
      const s = resolveLocaleText(spec.format.suffix, locale);
      const extra = spec.format.extraChars ?? '';
      return [`${p}0123456789-+.,%×^∞ ${extra}${s}`];
    }
  }
}
