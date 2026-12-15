import { expect, it } from 'vitest';
import { nextBatch, pageUnits } from './queue';

const pages = new Map([17, 18, 19, 20, 21, 22].map(n => [n, pageUnits(n, ['paragraph'])]));

it('stops after two following pages, advances only on scroll and reuses cached translations', () => {
  const cache = new Map<string, string>();
  for (const n of [18, 19, 20]) {
    const job = nextBatch(18, 62, pages, cache);
    expect(job).toMatchObject({ state: 'ready', page: n });
    if (job.state === 'ready') cache.set(job.batch[0].id, 'translated');
  }
  expect(nextBatch(18, 62, pages, cache)).toEqual({ state: 'waiting', page: 20 });
  expect(nextBatch(19, 62, pages, cache)).toMatchObject({ state: 'ready', page: 21 });
  expect(nextBatch(18, 62, pages, cache).state).toBe('waiting');
  expect(nextBatch(17, 62, pages, cache)).toMatchObject({ state: 'ready', page: 17 });
});

it('waits for the new current page after a jump even if later pages loaded first', () => {
  const partial = new Map(pages);
  partial.delete(20);
  expect(nextBatch(20, 62, partial, new Map())).toEqual({ state: 'loading', page: 20 });
  expect(nextBatch(20, 62, pages, new Map())).toMatchObject({ state: 'ready', page: 20 });
});

it('skips pages without text without extending the range or going past the last page', () => {
  const partial = new Map(pages);
  partial.set(19, []);
  partial.set(20, []);
  expect(nextBatch(19, 20, partial, new Map())).toEqual({ state: 'waiting', page: 20 });
  expect(nextBatch(19, 21, partial, new Map())).toMatchObject({ state: 'ready', page: 21 });
  expect(nextBatch(20, 20, partial, new Map())).toEqual({ state: 'waiting', page: 20 });
});

it('limits each request to eight segments or 1800 characters and resumes at the next untranslated segment', () => {
  const units = pageUnits(1, ['a'.repeat(1900), ...Array(10).fill('text')]);
  const document = new Map([[1, units]]);
  expect(nextBatch(1, 1, document, new Map())).toMatchObject({ batch: [units[0]] });
  expect(units[0].text.length).toBe(1800);
  const resumed = nextBatch(1, 1, document, new Map([[units[0].id, 'result']]));
  expect(resumed).toMatchObject({ batch: units.slice(1, 9) });
});
