import { extractDocument, type ExtractedDocument } from './dom-extractor';
import { renderTranslations, restoreTranslations } from './bilingual-renderer';
import { paragraphControls, invalidateRefinements } from './refinement';
import { batches } from './batches';
import { intact } from './formulas';
import type { ReadingStatus, TranslationResponse, TranslationUnit } from '../shared/translation-types';

let session: ReadingSession | undefined;
let settingsNotice: string | undefined;

class ReadingSession {
  private readonly done = new Set<string>();
  private readonly pending = new Set<string>();
  private readonly onRender;
  private readonly blocks = new Map<HTMLElement, TranslationUnit[]>();
  private range: TranslationUnit[] = [];
  private queue: TranslationUnit[][] = [];
  private running = 0;
  private paused = false;
  private error?: string;
  private timer?: number;

  constructor(private job: ExtractedDocument, private concurrency: number) {
    this.onRender = paragraphControls(job);
    for (const unit of job.units) {
      const element = job.elements.get(unit.id)!;
      const block = this.blocks.get(element) ?? [];
      block.push(unit);
      this.blocks.set(element, block);
    }
    window.addEventListener('scroll', this.schedule, { capture: true, passive: true });
    window.addEventListener('resize', this.schedule);
  }

  // Replace queued work when jumping between sections. No scroll means no
  // expansion of the window, even if the current queue has drained.
  private schedule = () => {
    if (this.paused || this.error) return;
    this.queue = [];
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.refresh(), 100);
  };

  private refresh() {
    if (session !== this || this.paused || this.error) return;
    const visible: TranslationUnit[] = [];
    const ahead: TranslationUnit[] = [];
    const height = window.innerHeight;
    for (const [element, units] of this.blocks) {
      if (!element.isConnected) continue;
      const rect = element.getBoundingClientRect();
      if (!rect.height || rect.bottom <= 0 || rect.top >= height * 3 ||
          rect.right <= 0 || rect.left >= window.innerWidth) continue;
      if (units.length === 1 || rect.height <= height) {
        (rect.top < height ? visible : ahead).push(...units);
        continue;
      }
      // A long article may be a single block. Approximate the position of
      // each chunk by its character offset instead of queuing the entire block.
      const length = units.reduce((sum, unit) => sum + unit.text.length, 0);
      let top = rect.top;
      for (const unit of units) {
        const bottom = top + rect.height * unit.text.length / length;
        if (bottom > 0 && top < height * 3) (top < height ? visible : ahead).push(unit);
        top = bottom;
      }
    }
    this.range = visible.concat(ahead);
    this.queue = batches(this.range.filter(unit => !this.pending.has(unit.id) && !this.done.has(unit.id)));
    this.pump();
  }

  resume() {
    this.paused = false;
    this.error = undefined;
    this.refresh();
  }

  pause() {
    this.paused = true;
    this.queue = [];
    window.clearTimeout(this.timer);
  }

  dispose() {
    this.pause();
    window.removeEventListener('scroll', this.schedule, true);
    window.removeEventListener('resize', this.schedule);
  }

  status(): ReadingStatus {
    const total = this.range.length;
    const done = this.range.filter(unit => this.done.has(unit.id)).length;
    const state = this.error ? 'error' : this.paused ? 'paused' : this.done.size === this.job.units.length
      ? 'complete' : this.running || this.queue.length ? 'running' : 'waiting';
    return { state, total, done, translated: this.done.size, error: this.error };
  }

  private pump() {
    while (session === this && !this.paused && !this.error && this.running < this.concurrency && this.queue.length) {
      void this.send(this.queue.shift()!);
    }
  }

  private async send(units: TranslationUnit[]) {
    this.running++;
    units.forEach(unit => this.pending.add(unit.id));
    try {
      const requestId = crypto.getRandomValues(new Uint32Array(4)).join('-');
      const response: TranslationResponse = await chrome.runtime.sendMessage({ type: 'TRANSLATE_UNITS', requestId, units });
      if (session !== this) return;
      if (response?.error) throw new Error(response.error);
      if (!response?.results || response.results.length !== units.length) throw new Error('译文不完整，请重试。');
      const valid = response.results.filter((result, i) => result.id === units[i].id && intact(units[i].text, result.text));
      renderTranslations(valid, this.job.elements, this.onRender);
      valid.forEach(result => this.done.add(result.id));
      if (valid.length !== units.length) throw new Error('模型更改了公式标记，已保留原文。请重试。');
    } catch (error) {
      this.error = error instanceof Error ? error.message : '翻译失败，请重试。';
    } finally {
      units.forEach(unit => this.pending.delete(unit.id));
      this.running--;
      this.pump();
    }
  }
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local' || !changes.translatorSettings) return;
  invalidateRefinements();
  if (session) {
    session.dispose();
    session = undefined;
    settingsNotice = '配置已更改，请重新开始翻译。';
  }
});

chrome.runtime.onMessage.addListener((message: { type: string; concurrency?: number }, _sender, sendResponse) => {
  if (message.type === 'READING_STATUS') {
    sendResponse(session?.status() ?? { state: 'idle', total: 0, done: 0, translated: 0, error: settingsNotice });
    return false;
  }
  if (message.type === 'TRANSLATE_PAGE') {
    if (!session) {
      restoreTranslations();
      const job = extractDocument();
      if (!job.units.length) {
        sendResponse({ ok: false, error: '当前页面没有可翻译的正文。' });
        return false;
      }
      session = new ReadingSession(job, message.concurrency === 2 || message.concurrency === 3 ? message.concurrency : 1);
    }
    settingsNotice = undefined;
    session.resume();
  } else if (message.type === 'PAUSE_PAGE') {
    session?.pause();
  } else if (message.type === 'RESTORE_PAGE') {
    session?.dispose();
    session = undefined;
    settingsNotice = undefined;
    restoreTranslations();
  } else if (message.type !== 'PING' && message.type !== 'BATCH_PROGRESS') {
    return false;
  }
  sendResponse({ ok: true });
  return false;
});
