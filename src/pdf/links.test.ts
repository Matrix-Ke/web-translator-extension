import { expect, it, vi } from 'vitest';
import type { PageViewport, PDFDocumentProxy } from 'pdfjs-dist';
import { contentsLinks, linkBox, linkLayer, readLinks, resolveDestination } from './links';

const viewport = {
  width: 400, height: 800, viewBox: [0, 0, 400, 800],
  convertToViewportPoint: (x: number, y: number) => [x, 800 - y],
} as PageViewport;
const annotation = { subtype: 'Link', rect: [100, 200, 200, 400] };
const doc = {
  numPages: 62,
  getDestination: async (name: string) => name === 'subsection.6.2'
    ? [{ num: 950, gen: 0 }, { name: 'XYZ' }, 100, 200, null] : null,
  getPageIndex: async () => 17,
  getPage: async () => ({ getViewport: () => viewport }),
} as unknown as PDFDocumentProxy;

it('keeps the target position for named headings and explicit destinations', async () => {
  expect(await resolveDestination(doc, 'subsection.6.2')).toMatchObject({ page: 18, x: .25, y: .75 });
  expect(await resolveDestination(doc, [17, { name: 'FitH' }, 100])).toMatchObject({ page: 18, y: .875 });
  expect(await resolveDestination(doc, [0, { name: 'Fit' }])).toMatchObject({ page: 1, x: 0, y: 0 });
  expect(await resolveDestination(doc, 'missing')).toBeUndefined();
  expect(await resolveDestination(doc, [62, { name: 'Fit' }])).toBeUndefined();
});

it('maps inverted and rotated PDF coordinates to responsive hit areas', () => {
  expect(linkBox(viewport, annotation.rect)).toEqual({ left: '25%', top: '50%', width: '25%', height: '25%' });
  const rotated = { width: 800, height: 400, convertToViewportPoint: (x: number, y: number) => [y, x] } as PageViewport;
  expect(linkBox(rotated, [200, 400, 100, 200])).toEqual({ left: '25%', top: '25%', width: '25%', height: '25%' });
  expect(linkBox(viewport, [-50, 100, -12, 200])).toBeUndefined();
});

it('keeps internal jumps in the reader and isolates web links', () => {
  const follow = vi.fn();
  const links = readLinks([
    { ...annotation, dest: 'subsection.6.2', overlaidText: '6.2 Compute Time' },
    { ...annotation, url: 'https://example.org/paper' },
    { ...annotation, url: 'javascript:void(0)' },
    { ...annotation, unsafeUrl: 'https://example.org/unsafe' },
    { ...annotation, url: 'file:///tmp/document.pdf' },
    { ...annotation, dest: 'hidden', annotationFlags: 2 },
    { ...annotation, dest: 'invalid', rect: [0] },
  ]);
  const layer = linkLayer(viewport, links, follow);
  expect(layer.children).toHaveLength(2);
  const button = layer.querySelector('button')!;
  expect(button.title).toBe('6.2 Compute Time');
  button.click();
  expect(follow).toHaveBeenCalledWith(links[0]);
  const external = layer.querySelector('a')!;
  expect(external.href).toBe('https://example.org/paper');
  expect(external.target).toBe('_blank');
  expect(external.rel).toBe('noopener noreferrer');
});

it('recovers contents headings without replacing ordinary prose with links', () => {
  const titles = ['6 Results', '6.1 Motion Generation Quality', '6.2 Compute Time'];
  const links = readLinks(titles.map(label => ({ ...annotation, dest: label, overlaidText: label })));
  const contents = titles.map(label => label + ' . . . . . 18').join(' ');
  expect(contentsLinks(contents, links)).toEqual(links);
  expect(contentsLinks('Regular text '.repeat(80) + contents, links)).toEqual([]);
  expect(contentsLinks('Short references to other sections', links)).toEqual([]);
});
