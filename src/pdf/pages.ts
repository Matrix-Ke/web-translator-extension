import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist';
import { paragraphs } from './paragraphs';
import { lookahead } from './queue';

const viewer = document.getElementById('viewer')!;
const content = document.getElementById('content')!;
const sheet = document.getElementById('sheet')!;
const list = document.getElementById('paragraphs')!;

// Keep a page's top edge fixed when a placeholder above it gains its real height.
export function preservePosition(pane: HTMLElement, anchor: HTMLElement, mutate: () => void) {
  const before = anchor.offsetTop;
  mutate();
  const shift = anchor.offsetTop - before;
  if (shift) pane.scrollTop += shift;
}

export class Pages {
  private current = 1;
  private drawings = new Map<number, RenderTask | null>();
  private extracted = new Set<number>();
  private disposed = false;
  private positions = new Map<HTMLElement, { width: number; height: number; fraction: number }>();
  private resize = new ResizeObserver(() => {
    if (this.disposed) return;
    this.restoreSize(viewer, this.paper(this.current));
    this.restoreSize(content, this.text(this.current));
  });

  constructor(private doc: PDFDocumentProxy,
    private onPage: (n: number) => void,
    private onText: (n: number, blocks: string[], failed: boolean) => void) {
    const papers = document.createDocumentFragment();
    const texts = document.createDocumentFragment();
    for (let n = 1; n <= doc.numPages; n++) {
      const paper = document.createElement('div');
      paper.className = 'paper';
      paper.dataset.page = String(n);
      papers.append(paper);
      const text = document.createElement('div');
      text.className = 'page-text';
      text.dataset.page = String(n);
      texts.append(text);
    }
    sheet.replaceChildren(papers);
    list.replaceChildren(texts);
    this.resize.observe(viewer);
    this.resize.observe(content);
    viewer.onscroll = () => this.scrolled(viewer, sheet);
    content.onscroll = () => this.scrolled(content, list);
  }

  dispose() {
    this.disposed = true;
    this.resize.disconnect();
    viewer.onscroll = content.onscroll = null;
    for (const task of this.drawings.values()) task?.cancel();
    sheet.replaceChildren();
    list.replaceChildren();
  }

  private remember(pane: HTMLElement, item: HTMLElement) {
    this.positions.set(pane, {
      width: pane.clientWidth, height: pane.clientHeight,
      fraction: Math.max(0, (pane.scrollTop - item.offsetTop) / item.offsetHeight),
    });
  }

  // A resize can move all the page boundaries without changing scrollTop.
  // Chrome may deliver its scroll event before the ResizeObserver callback.
  private restoreSize(pane: HTMLElement, item: HTMLElement) {
    const saved = this.positions.get(pane);
    if (!saved || (saved.width === pane.clientWidth && saved.height === pane.clientHeight)) return false;
    pane.scrollTop = item.offsetTop + saved.fraction * item.offsetHeight;
    this.remember(pane, item);
    return true;
  }

  private scrolled(pane: HTMLElement, pages: HTMLElement) {
    const item = pages.children[this.current - 1] as HTMLElement;
    if (this.restoreSize(pane, item)) return;
    // Each pane scrolls freely within the page. Only synchronize when crossing a boundary.
    const marker = pane.scrollTop + Math.min(100, pane.clientHeight * .2);
    let low = 0, high = pages.children.length;
    while (low + 1 < high) {
      const mid = Math.floor((low + high) / 2);
      if ((pages.children[mid] as HTMLElement).offsetTop <= marker) low = mid;
      else high = mid;
    }
    if (low + 1 !== this.current) this.jump(low + 1, pane);
    else this.remember(pane, item);
  }

  jump(number: number, origin?: HTMLElement) {
    const n = this.current = Math.max(1, Math.min(number, this.doc.numPages));
    if (origin !== viewer) viewer.scrollTop = this.paper(n).offsetTop;
    if (origin !== content) content.scrollTop = this.text(n).offsetTop;
    this.remember(viewer, this.paper(n));
    this.remember(content, this.text(n));
    this.onPage(n);
    for (const [index, task] of this.drawings) {
      if (Math.abs(index - n) <= 1) continue;
      task?.cancel();
      this.drawings.delete(index);
      this.paper(index).replaceChildren();
    }
    for (const index of [n, n + 1, n - 1, n + lookahead]) {
      if (index < 1 || index > this.doc.numPages) continue;
      if (Math.abs(index - n) <= 1 && !this.drawings.has(index)) void this.draw(index);
      if (!this.extracted.has(index)) void this.extract(index);
    }
  }

  private paper(n: number) { return sheet.children[n - 1] as HTMLElement; }
  text(n: number) { return list.children[n - 1] as HTMLElement; }

  zoom(value: number) {
    const paper = this.paper(this.current);
    const fraction = (viewer.scrollTop - paper.offsetTop) / paper.offsetHeight;
    sheet.style.width = value * 100 + '%';
    viewer.scrollTop = paper.offsetTop + Math.max(0, fraction) * paper.offsetHeight;
  }

  private async draw(n: number) {
    this.drawings.set(n, null);
    try {
      const source = await this.doc.getPage(n);
      if (this.disposed || this.drawings.get(n) !== null) return;
      const base = source.getViewport({ scale: 1 });
      const viewport = source.getViewport({ scale: Math.min(2000 / base.width, 3200 / base.height) });
      const paper = this.paper(n);
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      preservePosition(viewer, this.paper(this.current), () => {
        paper.style.aspectRatio = canvas.width + ' / ' + canvas.height;
        paper.replaceChildren(canvas);
      });
      const task = source.render({ canvas, viewport });
      this.drawings.set(n, task);
      await task.promise;
      source.cleanup();
    } catch (error) {
      if (this.disposed || !this.drawings.has(n) ||
          (error instanceof Error && error.name === 'RenderingCancelledException')) return;
      this.paper(n).textContent = '原版渲染失败';
    }
  }

  private async extract(n: number) {
    this.extracted.add(n);
    let blocks: string[];
    try {
      const source = await this.doc.getPage(n);
      if (this.disposed) return;
      const result = await source.getTextContent();
      blocks = paragraphs(result.items.filter(item => 'str' in item));
    } catch {
      if (!this.disposed) this.onText(n, [], true);
      return;
    }
    if (!this.disposed) this.onText(n, blocks, false);
  }
}
