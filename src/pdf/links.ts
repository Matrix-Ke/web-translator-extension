import type { PageViewport, PDFDocumentProxy } from 'pdfjs-dist';

type Destination = string | unknown[];
export interface PdfLink {
  label: string;
  rect: number[];
  target: Destination | URL;
}

function fraction(value: number) {
  return Math.max(0, Math.min(1, value));
}

// Only use PDF.js link annotations, never document scripts, launch actions or raw unsafeUrl.
export function readLinks(annotations: Record<string, unknown>[]): PdfLink[] {
  const links: PdfLink[] = [];
  for (const { subtype, rect, dest, url, overlaidText, annotationFlags } of annotations) {
    if (subtype !== 'Link' || !Array.isArray(rect) || rect.length !== 4 || !rect.every(Number.isFinite)) continue;
    if (typeof annotationFlags === 'number' && (annotationFlags & (2 | 32))) continue; // Hidden or NoView
    const label = typeof overlaidText === 'string' ? overlaidText.trim() : '';
    if ((typeof dest === 'string' && dest) || (Array.isArray(dest) && dest.length >= 2)) {
      links.push({ label, rect, target: dest });
    } else if (typeof url === 'string') {
      try {
        const target = new URL(url);
        if (['http:', 'https:'].includes(target.protocol) && !target.username && !target.password) {
          links.push({ label, rect, target });
        }
      } catch { /* Ignore malformed links without affecting the page. */ }
    }
  }
  return links;
}

export function linkBox(view: PageViewport, rect: number[]) {
  const [x1, y1] = view.convertToViewportPoint(rect[0], rect[1]);
  const [x2, y2] = view.convertToViewportPoint(rect[2], rect[3]);
  const left = fraction(Math.min(x1, x2) / view.width);
  const top = fraction(Math.min(y1, y2) / view.height);
  const width = fraction(Math.max(x1, x2) / view.width) - left;
  const height = fraction(Math.max(y1, y2) / view.height) - top;
  if (width <= 0 || height <= 0) return;
  return { left: left * 100 + '%', top: top * 100 + '%', width: width * 100 + '%', height: height * 100 + '%' };
}

export async function resolveDestination(doc: PDFDocumentProxy, dest: Destination) {
  const data = typeof dest === 'string' ? await doc.getDestination(dest) : dest;
  if (!data || data.length < 2) return;
  const [ref, mode, a, b, , top] = data;
  const index = typeof ref === 'number' ? ref :
    ref && Number.isInteger(ref.num) && Number.isInteger(ref.gen) ? await doc.getPageIndex(ref) : -1;
  if (!Number.isInteger(index) || index < 0 || index >= doc.numPages) return;
  const page = index + 1;
  const view = (await doc.getPage(page)).getViewport({ scale: 1 });
  const kind = mode?.name;
  const x = kind === 'XYZ' || kind === 'FitR' || kind === 'FitV' || kind === 'FitBV' ? a : null;
  const y = kind === 'XYZ' ? b : kind === 'FitR' ? top : kind === 'FitH' || kind === 'FitBH' ? a : null;
  const [left, down] = view.convertToViewportPoint(
    Number.isFinite(x) ? x : view.viewBox[0], Number.isFinite(y) ? y : view.viewBox[3]);
  return {
    page, aspect: view.width / view.height,
    x: Number.isFinite(x) ? fraction(left / view.width) : 0,
    y: Number.isFinite(y) ? fraction(down / view.height) : 0,
  };
}

export function linkLayer(view: PageViewport, links: PdfLink[], follow: (link: PdfLink) => void) {
  const layer = document.createElement('div');
  layer.className = 'pdf-links';
  for (const link of links) {
    const box = linkBox(view, link.rect);
    if (!box) continue;
    const target = link.target;
    let element: HTMLElement;
    if (target instanceof URL) {
      const anchor = document.createElement('a');
      anchor.href = target.href;
      anchor.target = '_blank';
      anchor.rel = 'noopener noreferrer';
      anchor.title = target.href;
      element = anchor;
    } else {
      const button = document.createElement('button');
      button.type = 'button';
      button.title = link.label || '跳转至文档内的目标位置';
      button.onclick = () => follow(link);
      element = button;
    }
    element.setAttribute('aria-label', link.label || element.title);
    Object.assign(element.style, box);
    layer.append(element);
  }
  return layer;
}

// Recover linked titles when the table filter excluded a contents page with dot leaders.
export function contentsLinks(text: string, links: PdfLink[]) {
  const entries = links.filter(link => !(link.target instanceof URL) && /\p{L}/u.test(link.label));
  if (entries.length < 3 || (text.match(/(?:\.\s*){4,}/g)?.length ?? 0) < 3) return [];
  const labels = entries.reduce((sum, link) => sum + link.label.replace(/\s/g, '').length, 0);
  return labels > text.replace(/[.\s]/g, '').length * .55 ? entries : [];
}
