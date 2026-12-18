import { getDocument, GlobalWorkerOptions, type PDFDocumentLoadingTask, type PDFDocumentProxy } from 'pdfjs-dist';
import worker from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { getSettings } from '../shared/storage';
import { translateUnits } from '../background/translation-service';
import type { TranslationUnit } from '../shared/translation-types';
import { Pages, preservePosition } from './pages';
import { lookahead, nextBatch, pageUnits } from './queue';
import { initialPage, pdfSource } from './source';
import { isReadingParagraph } from './paragraphs';
import './reader.css';

GlobalWorkerOptions.workerSrc = worker;
const el = (id: string) => document.getElementById(id)!;
const button = (id: string) => el(id) as HTMLButtonElement;
const pageInput = el('number') as HTMLInputElement;
const fileInput = el('file') as HTMLInputElement;
const progress = document.querySelector('progress')!;
const cache = new Map<string, { initial: string; refined?: string }>();
let loading: PDFDocumentLoadingTask | undefined;
let pdf: PDFDocumentProxy | undefined;
let reader: Pages | undefined;
const units = new Map<number, TranslationUnit[]>();
let pending: { page: number; controller: AbortController } | undefined;
let timer: number | undefined;
let paused = false;
let page = 1;
let zoom = 1;
let revision = 0;
let running = false;
let download: AbortController | undefined;

function message(text: string, error = false) {
  el('message').textContent = text;
  el('message').classList.toggle('error', error);
}

function update() {
  const current = units.get(page) ?? [];
  const done = current.filter(u => cache.has(u.id)).length;
  progress.max = current.length || 1;
  progress.value = done;
  button('translate').disabled = !pdf;
  button('translate').textContent = running ? '暂停翻译' : paused ? '继续翻译' : '开始翻译';
  if (pdf) {
    if (!running) message(paused ? '已暂停 · 已发出的请求仍可能计费' : '随滚动翻译 · 启动后将当前页和后 2 页的文字发送至当前服务');
    else {
      const job = nextBatch(page, pdf.numPages, units, cache);
      const status = job.state === 'loading' ? '正在读取第 ' + job.page + ' 页'
        : job.state === 'ready' ? (job.page === page ? '正在翻译' : '正在预译第 ' + job.page + ' 页')
        : job.page === pdf.numPages ? '当前范围已完成 · 已到文末' : '已预读至第 ' + job.page + ' 页 · 等待滚动';
      const count = current.length ? ` · ${done}/${current.length} 段` : '';
      message(`第 ${page} 页${count} · ${status}`);
    }
  }
  button('prev').disabled = !pdf || page <= 1;
  button('next').disabled = !pdf || page >= pdf.numPages;
  pageInput.disabled = !pdf;
  if (document.activeElement !== pageInput) pageInput.value = String(page);
  el('pages').textContent = '/ ' + (pdf?.numPages ?? '—');
  for (const id of ['fit','larger','smaller']) button(id).disabled = !pdf;
}

async function showProvider() {
  const settings = await getSettings();
  const provider = settings.providers[settings.activeProvider];
  el('provider').textContent = provider.name + ' · ' + provider.model + ' → ' + settings.targetLanguage;
}

function renderTranslation(unit: TranslationUnit, container: HTMLElement) {
  const pair = cache.get(unit.id);
  if (!pair) return;
  const output = document.createElement('div');
  output.className = 'translation';
  const text = document.createElement('span');
  const refine = document.createElement('button');
  let detailed = !!pair.refined;
  function display() {
    text.textContent = detailed ? pair!.refined! : pair!.initial;
    refine.textContent = detailed ? '查看初译' : pair!.refined ? '查看精翻' : '精翻';
  }
  refine.onclick = async () => {
    const token = revision;
    if (!pair.refined) {
      refine.disabled = true;
      refine.textContent = '精翻中…';
      try {
        const [result] = await translateUnits([unit], true);
        if (revision !== token) return;
        pair.refined = result.text;
      } catch (error) {
        if (revision === token) message(error instanceof Error ? error.message : '精翻失败', true);
        return;
      } finally {
        refine.disabled = false;
        display();
      }
    }
    detailed = !detailed;
    display();
  };
  display();
  output.append(text, refine);
  container.append(output);
}

function showParagraphs(n: number, blocks: string[], failed: boolean, contents = false) {
  if (!reader) return;
  const pageQueue: TranslationUnit[] = [];
  const list = reader.text(n);
  const fragment = document.createDocumentFragment();
  if (!blocks.length) {
    const empty = document.createElement('small');
    empty.textContent = failed ? '本页文字解析失败，已跳过。' : '未提取到可翻译的正文。扫描件暂不支持 OCR。';
    fragment.append(empty);
  }
  for (const [index, text] of blocks.entries()) {
    const translate = !contents && isReadingParagraph(text);
    const parts = translate ? pageUnits(n, [text]) : [];
    for (const [part, originalText] of (translate ? parts.map(unit => unit.text) : [text]).entries()) {
      const block = document.createElement('article');
      const original = document.createElement('p');
      original.textContent = originalText;
      block.id = `pdf-${n}-${index}-${part}`;
      if (translate) pageQueue.push({ id: block.id, text: originalText });
      block.append(original);
      fragment.append(block);
    }
  }
  units.set(n, pageQueue);
  preservePosition(el('content'), reader.text(page), () => list.replaceChildren(fragment));
  update();
  void pump();
}

function cancelPending() {
  pending?.controller.abort();
  pending = undefined;
  window.clearTimeout(timer);
  timer = undefined;
}

function toggle() {
  if (running) cancelPending();
  running = !running;
  paused = !running;
  update();
  void pump();
}

function onPage(n: number) {
  page = n;
  if (pending && (pending.page < page || pending.page > page + lookahead)) cancelPending();
  update();
  // Let a scrollbar drag settle before sending any new text.
  window.clearTimeout(timer);
  timer = undefined;
  if (running) timer = window.setTimeout(() => {
    timer = undefined;
    void pump();
  }, 180);
}

async function pump() {
  if (!running || !pdf || pending || timer !== undefined) return;
  const job = nextBatch(page, pdf.numPages, units, cache);
  if (job.state !== 'ready') return;
  const controller = new AbortController();
  pending = { page: job.page, controller };
  try {
    const results = await translateUnits(job.batch, false, controller.signal);
    if (controller.signal.aborted) return;
    for (const [i, result] of results.entries()) {
      cache.set(result.id, { initial: result.text });
      const block = el(result.id);
      const above = block.getBoundingClientRect().bottom < el('content').getBoundingClientRect().top;
      const height = block.offsetHeight;
      renderTranslation(job.batch[i], block);
      if (above) el('content').scrollTop += block.offsetHeight - height;
    }
    pending = undefined;
    update();
    void pump();
  } catch (error) {
    if (controller.signal.aborted) return;
    pending = undefined;
    running = false;
    paused = true;
    update();
    message(error instanceof Error ? error.message : '翻译失败，请重试。', true);
  }
}

function setZoom(value: number) {
  zoom = Math.max(1, Math.min(3, value));
  reader?.zoom(zoom);
  button('fit').textContent = zoom === 1 ? '适宽' : Math.round(zoom * 100) + '%';
}

function resetReader() {
  cancelPending();
  paused = running = false;
  cache.clear();
  units.clear();
  reader?.dispose();
  reader = undefined;
}

function openReader(start: number) {
  if (!pdf) return;
  reader = new Pages(pdf, onPage, showParagraphs);
  reader.jump(start);
}

async function load(input: File | URL) {
  const token = ++revision;
  resetReader();
  button('allow').hidden = true;
  button('allow').onclick = null;
  download?.abort();
  download = new AbortController();
  void loading?.destroy();
  loading = undefined;
  pdf = undefined;
  page = 1;
  setZoom(1);
  el('sheet').style.width = '100%';
  update();
  el('filename').textContent = input instanceof File ? input.name : input.pathname.split('/').pop() || input.hostname;
  message('正在本机打开 PDF…');
  try {
    const start = input instanceof File ? 1 : initialPage(input);
    let data: ArrayBuffer;
    if (input instanceof File) {
      data = await input.arrayBuffer();
    } else {
      // The action's temporary activeTab grant or CORS is usually enough.
      const response = await fetch(input, { credentials: 'omit', signal: download.signal }).catch(async error => {
        const origins = [input.protocol + '//' + input.hostname + '/*'];
        const granted = await chrome.permissions.contains({ origins }).catch(() => false);
        if (!granted && token === revision && input.protocol === 'https:') {
          const allow = button('allow');
          allow.hidden = false;
          allow.textContent = '允许读取 ' + input.hostname + ' 并重试';
          allow.onclick = async () => {
            const ok = await chrome.permissions.request({ origins }).catch(() => false);
            if (token !== revision) return;
            if (ok) void load(input);
            else message('未获得网站访问权限，请先下载 PDF，再点击「打开文件」。', true);
          };
        }
        throw error;
      });
      if (!response.ok) throw new Error('download');
      data = await response.arrayBuffer();
    }
    if (token !== revision) return;
    loading = getDocument({
      data, useWasm: false, useWorkerFetch: false,
      cMapUrl: chrome.runtime.getURL('pdfjs/cmaps/'), cMapPacked: true,
      standardFontDataUrl: chrome.runtime.getURL('pdfjs/standard_fonts/'),
    });
    const documentPdf = await loading.promise;
    if (token !== revision) return;
    pdf = documentPdf;
    pageInput.max = String(pdf.numPages);
    openReader(start);
  } catch (error) {
    if (token !== revision) return;
    message(error instanceof Error && error.name === 'PasswordException'
      ? '此文件需要密码，请选择已解密的 PDF。'
      : '未能直接读取 PDF。若链接需要登录或无访问权限，请先下载，再点击「打开文件」。', true);
  }
}

button('open').onclick = () => fileInput.click();
fileInput.onchange = () => {
  const file = fileInput.files?.[0];
  if (file) void load(file);
  fileInput.value = '';
};
button('settings').onclick = () => void chrome.runtime.openOptionsPage();
button('prev').onclick = () => reader?.jump(page - 1);
button('next').onclick = () => reader?.jump(page + 1);
pageInput.onfocus = () => pageInput.select();
pageInput.onchange = () => {
  const requested = pageInput.valueAsNumber;
  if (pdf) pageInput.value = String(Math.max(1, Math.min(pdf.numPages, Math.trunc(requested) || page)));
  if (pageInput.valueAsNumber !== page) reader?.jump(pageInput.valueAsNumber);
};
pageInput.onkeydown = e => { if (e.key === 'Enter') pageInput.blur(); };
button('larger').onclick = () => setZoom(zoom + .25);
button('smaller').onclick = () => setZoom(zoom - .25);
button('fit').onclick = () => setZoom(1);
button('translate').onclick = toggle;
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local' || !changes.translatorSettings) return;
  void showProvider();
  if (!pdf) return;
  revision++;
  resetReader();
  openReader(page);
});
void showProvider();
async function start() {
  const id = new URLSearchParams(location.search).get('source');
  if (id) {
    const tab = await chrome.tabs.get(Number(id)).catch(() => undefined);
    const url = pdfSource(tab?.url ?? '', tab?.title);
    if (url && url.protocol !== 'file:') return load(url);
  }
  message('点击「打开文件」选择本地 PDF。文件在浏览器内解析，扫描件暂不支持 OCR。');
}
void start();
