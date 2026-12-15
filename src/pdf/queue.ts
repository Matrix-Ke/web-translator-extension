import type { TranslationUnit } from '../shared/translation-types';

export const lookahead = 2;
const maxChars = 1800;

export function pageUnits(page: number, blocks: string[]): TranslationUnit[] {
  const units: TranslationUnit[] = [];
  for (let rest of blocks) {
    while (rest) {
      const space = rest.length > maxChars ? rest.lastIndexOf(' ', maxChars) : -1;
      const limit = space > maxChars / 2 ? space : maxChars;
      units.push({ id: `pdf-${page}-${units.length}`, text: rest.slice(0, limit) });
      rest = rest.slice(limit).trim();
    }
  }
  return units;
}

// Re-evaluate the visible page after every batch. Finishing a page never advances the window.
export function nextBatch(current: number, total: number, pages: Map<number, TranslationUnit[]>,
  cache: ReadonlyMap<string, unknown>) {
  const end = Math.min(total, current + lookahead);
  for (let n = current; n <= end; n++) {
    const units = pages.get(n);
    if (!units) return { state: 'loading', page: n } as const;
    const batch: TranslationUnit[] = [];
    let length = 0;
    for (const unit of units) {
      if (cache.has(unit.id)) continue;
      if (batch.length === 8 || length + unit.text.length > maxChars) break;
      batch.push(unit);
      length += unit.text.length;
    }
    if (batch.length) return { state: 'ready', page: n, batch } as const;
  }
  return { state: 'waiting', page: end } as const;
}
