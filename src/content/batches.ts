import type { TranslationUnit } from '../shared/translation-types';

const MAX_UNITS_PER_BATCH = 8;
export const FIRST_BATCH_CHARACTERS = 600;
export const MAX_BATCH_CHARACTERS = 1_800;

export function batches(units: TranslationUnit[]): TranslationUnit[][] {
  const result: TranslationUnit[][] = [];
  let current: TranslationUnit[] = [];
  let characters = 0;
  for (const unit of units) {
    const limit = result.length ? MAX_BATCH_CHARACTERS : FIRST_BATCH_CHARACTERS;
    const exceeds = current.length >= MAX_UNITS_PER_BATCH || (current.length > 0 && characters + unit.text.length > limit);
    if (exceeds) {
      result.push(current);
      current = [];
      characters = 0;
    }
    current.push(unit);
    characters += unit.text.length;
  }
  if (current.length) result.push(current);
  return result;
}
