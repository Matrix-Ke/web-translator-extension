import { describe, expect, it } from 'vitest';
import { batches } from '../content/batches';

describe('translation batching', () => {
  it('limits each batch to eight units', () => {
    const units = Array.from({ length: 17 }, (_, index) => ({ id: String(index), text: 'text' }));
    expect(batches(units).map((batch) => batch.length)).toEqual([8, 8, 1]);
  });

  it('splits large batches by character count', () => {
    const units = Array.from({ length: 3 }, (_, index) => ({ id: String(index), text: 'x'.repeat(850) }));
    expect(batches(units).map((batch) => batch.length)).toEqual([1, 2]);
  });
});
