import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist';
import { contentsLinks, linkLayer, readLinks, resolveDestination, type PdfLink } from './links';
import { paragraphs } from './paragraphs';
import { lookahead } from './queue';

const viewer = document.getElementById('viewer')!;
const content = document.getElementById('content')!;
const sheet = document.getElementById('sheet')!;
const list = document.getElementById('paragraphs')!;
const back = document.getElementById('back')!;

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
  private navigation = 0;
  private heading?: string;
  private history: { page: number; left: number; top: number; textTop: number }[] = [];
  private positions = new Map<HTMLElement, { width: number; height: number; fraction: number }>();
  private resize = new ResizeObserver(() => {
    if (this.disposed) return;
    this.restoreSize(viewer, this.paper(this.current));
    this.restoreSize(content, this.text(this.current));
  });

  constructor(private doc: PDFDocumentProxy,
    private onPage: (n: number) => void,
    private onText: (n: number, blocks: string[], failed: boolean, contents?: boolean) => void) {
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
    back.hidden = true;
    back.onclick = () => {
      const previous = this.history.pop();
      if (!previous) return;
      back.hidden = !this.history.length;
      this.jump(previous.page);
      viewer.scrollLeft = previous.left;
      viewer.scrollTop += previous.top;
      content.scrollTop += previous.textTop;
    };
    this.resize.observe(viewer);
    this.resize.observe(content);
    viewer.onscroll = () => this.scrolled(viewer, sheet);
    content.onscroll = () => this.scrolled(content, list);
  }

  dispose() {
    this.disposed = true;
    back.hidden = true;
    back.onclick = null;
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

  private async follow(link: PdfLink) {
    if (link.target instanceof URL) return;
    const token = ++this.navigation;
    const target = await resolveDestination(this.doc, link.target).catch(() => undefined);
    if (this.disposed || token !== this.navigation) return;
    if (!target) {
      document.getElementById('message')!.textContent = '无法找到 PDF 中的链接目标。';
      return;
    }
    this.history.push({
      page: this.current, left: viewer.scrollLeft,
      top: viewer.scrollTop - this.paper(this.current).offsetTop,
      textTop: content.scrollTop - this.text(this.current).offsetTop,
    });
    back.hidden = false;
    const paper = this.paper(target.page);
    paper.style.aspectRatio = String(target.aspect);
    this.jump(target.page);
    const height = paper.clientWidth / target.aspect;
    const margin = Math.min(100, viewer.clientHeight * .2) + 2;
    viewer.scrollTop = paper.offsetTop + Math.max(0, Math.min(height - margin, target.y * height - 24));
    viewer.scrollLeft = Math.max(0, target.x * paper.clientWidth - 60);
    this.heading = link.label;
    this.alignHeading();
  }

  private alignHeading() {
    if (!this.heading) return;
    const normalize = (s: string) => s.replace(/\s/g, '').toLowerCase();
    const heading = normalize(this.heading);
    const article = Array.from(this.text(this.current).querySelectorAll('article p'))
      .find(p => normalize(p.textContent ?? '') === heading);
    if (!article) return;
    content.scrollTop += article.getBoundingClientRect().top - content.getBoundingClientRect().top - 22;
    this.heading = undefined;
  }

  jump(number: number, origin?: HTMLElement) {
    this.navigation++;
    this.heading = undefined;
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
      const surface = document.createElement('div');
      surface.className = 'pdf-surface';
      surface.append(canvas);
      preservePosition(viewer, this.paper(this.current), () => {
        paper.style.aspectRatio = canvas.width + ' / ' + canvas.height;
        paper.replaceChildren(surface);
      });
      void source.getAnnotations({ intent: 'display' }).then(annotations => {
        if (this.disposed || !surface.isConnected) return;
        surface.append(linkLayer(viewport, readLinks(annotations), link => void this.follow(link)));
      }).catch(() => { /* Broken annotations must not hide the page. */ });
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
    let entries: PdfLink[] = [];
    try {
      const source = await this.doc.getPage(n);
      if (this.disposed) return;
      const result = await source.getTextContent();
      const items = result.items.filter(item => 'str' in item);
      const text = items.map(item => item.str).join(' ');
      if (/(?:\.\s*){4,}/.test(text)) {
        const annotations = await source.getAnnotations({ intent: 'display' }).catch(() => []);
        entries = contentsLinks(text, readLinks(annotations));
      }
      blocks = entries.length ? entries.map(entry => entry.label) : paragraphs(items);
    } catch {
      if (!this.disposed) this.onText(n, [], true);
      return;
    }
    if (this.disposed) return;
    this.onText(n, blocks, false, entries.length > 0);
    if (entries.length) {
      const section = this.text(n);
      preservePosition(content, this.text(this.current), () => {
        section.classList.add('contents');
        section.querySelectorAll('article p').forEach((p, i) => {
          const entry = entries[i];
          if (!entry || entry.label !== p.textContent) return;
          const button = document.createElement('button');
          button.type = 'button';
          button.className = 'toc-link';
          const prefix = entry.label.match(/^[A-Z0-9]+(?:\.\d+)*\s/)?.[0] ?? '';
          const depth = Math.min(2, prefix.split('.').length - 1);
          p.parentElement!.style.paddingInlineStart = depth * 16 + 'px';
          if (!depth) button.classList.add('chapter');
          button.textContent = entry.label;
          button.onclick = () => void this.follow(entry);
          p.replaceChildren(button);
        });
      });
    }
    if (this.current === n) this.alignHeading();
  }
}
