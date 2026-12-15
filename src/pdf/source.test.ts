import { expect, it } from 'vitest';
import { initialPage, pdfSource } from './source';

it('recognizes arXiv PDF routes and keeps the requested page', () => {
  const url = pdfSource('https://arxiv.org/pdf/2310.17274v2#page=18&zoom=120')!;
  expect(initialPage(url)).toBe(18);
  expect(pdfSource('https://arxiv.org/html/2310.17274v2')).toBeUndefined();
  expect(pdfSource('https://notarxiv.org/pdf/123')).toBeUndefined();
});

it('only treats positive integral page anchors as PDF page numbers', () => {
  for (const hash of ['page=13.46', 'page=-2', 'page=0', 'section1', '']) {
    expect(initialPage(new URL('https://example.org/paper.pdf#' + hash))).toBe(1);
  }
});

it('recognizes file URLs, query strings and PDF response titles', () => {
  expect(pdfSource('file:///tmp/paper.PDF')?.protocol).toBe('file:');
  expect(pdfSource('https://example.org/a.PDF?download=1')?.search).toBe('?download=1');
  expect(pdfSource('https://example.org/get', 'paper.pdf')?.pathname).toBe('/get');
  expect(pdfSource('https://example.org/get?file=paper.pdf')).toBeDefined();
});

it('rejects unsupported schemes, credentials and non-PDF pages', () => {
  for (const input of ['data:text/plain,a.pdf', 'chrome://settings/test.pdf', 'https://a:b@example.org/paper.pdf',
    'https://example.org/paper.pdf.html', 'not a URL']) {
    expect(pdfSource(input)).toBeUndefined();
  }
});
