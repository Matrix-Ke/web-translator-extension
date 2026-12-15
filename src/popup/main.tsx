import { useEffect, useState, type ReactElement } from 'react';
import { createRoot } from 'react-dom/client';
import type { ReadingStatus, TranslatorSettings } from '../shared/translation-types';
import { providerLabel } from '../shared/settings-schema';
import { pdfSource } from '../pdf/source';
import './popup.css';

const paths = {
  settings: 'M9 3.7 9.6 2h4.8l.6 1.7 2.1 1.2 1.8-.3 2.4 4.1-1.2 1.4v3.8l1.2 1.4-2.4 4.1-1.8-.3-2.1 1.2-.6 1.7H9.6L9 20.3l-2.1-1.2-1.8.3-2.4-4.1 1.2-1.4v-3.8L2.7 8.7l2.4-4.1 1.8.3L9 3.7ZM15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0Z',
  arrow: 'M2 12h19m-6-6 6 6-6 6',
  translate: 'M2 5h12M8 2v3m3 0c-1 6-4 10-9 13m2-9c1 3 3 5 6 7m2 5 5-13 5 13m-8-4h6',
  pause: 'M8 5v14m8-14v14',
  play: 'M6 4v16l13-8z',
  restore: 'M3 4v6h6M3 10a9 9 0 1 1 2 8',
  done: 'm4 12 5 5L20 6',
  layers: 'm2 7 10-5 10 5-10 5L2 7Zm0 5 10 5 10-5M2 17l10 5 10-5',
};
function Icon({ name }: { name: keyof typeof paths }) {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d={paths[name]} /></svg>;
}

const languages: Record<string, string> = {
  'Chinese (Simplified)': '简体中文', English: '英语', Japanese: '日语', Korean: '韩语',
  French: '法语', German: '德语', Spanish: '西班牙语',
};
const idle: ReadingStatus = { state: 'idle', total: 0, done: 0, translated: 0 };
const labels = {
  idle: '翻译当前页面', running: '暂停翻译', waiting: '暂停自动翻译',
  error: '重试翻译', paused: '继续翻译', complete: '翻译完成',
};

async function readStatus(tabId: number): Promise<ReadingStatus> {
  try {
    return await chrome.tabs.sendMessage(tabId, {type: 'READING_STATUS'}) ?? idle;
  } catch {
    return idle;
  }
}

function Popup(): ReactElement {
  const [settings, setSettings] = useState<TranslatorSettings>();
  const [tabId, setTabId] = useState<number>();
  const [pdf, setPdf] = useState<URL>();
  const [status, setStatus] = useState(idle);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const provider = settings?.providers[settings.activeProvider];
  const { state, total, done } = status;
  const active = state === 'running' || state === 'waiting';
  const percent = total ? Math.round(done * 100 / total) : 0;

  useEffect(() => {
    chrome.runtime.sendMessage({ type: 'GET_SETTINGS' }).then(setSettings);
    chrome.tabs.query({ active: true, currentWindow: true }).then(async ([tab]) => {
      if (!tab?.id) return setError('未找到当前标签页。');
      setPdf(pdfSource(tab.url ?? '', tab.title));
      setStatus(await readStatus(tab.id));
      setTabId(tab.id);
    });
  }, []);

  useEffect(() => {
    if (!tabId || busy || !active) return;
    let disposed = false;
    const timer = window.setInterval(async () => {
      const value = await readStatus(tabId);
      if (!disposed) setStatus(value);
    }, 500);
    return () => { disposed = true; window.clearInterval(timer); };
  }, [tabId, busy, active]);

  async function openPdf() {
    setBusy(true);
    setError('');
    try {
      const reader = new URL(chrome.runtime.getURL('src/pdf/index.html'));
      if (tabId && pdf && pdf.protocol !== 'file:') reader.searchParams.set('source', String(tabId));
      await chrome.tabs.create({ url: reader.href });
      window.close();
    } catch {
      setError('未能打开 PDF 阅读页，请重新加载扩展。');
      setBusy(false);
    }
  }

  async function run(restore = false) {
    if (!tabId) return;
    setBusy(true);
    setError('');
    try {
      const response = active && !restore
        ? await chrome.tabs.sendMessage(tabId, {type: 'PAUSE_PAGE'})
        : await chrome.runtime.sendMessage({ type: restore ? 'RESTORE_TAB' : 'TRANSLATE_TAB', tabId });
      if (!response?.ok) throw new Error(response?.error ?? '页面不可用，请刷新后重试。');
      setStatus(await readStatus(tabId));
    } catch (e) {
      setError(e instanceof Error ? e.message : '请刷新后重试。');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main>
      <header>
        <img src="/icons/book.svg" width="36" height="36" alt="" />
        <div className="identity">
          <h1>双语阅读</h1>
          <p>{provider && providerLabel(provider.id)}{provider?.model && ' · ' + provider.model}</p>
        </div>
        <button className="settings" title="翻译设置" aria-label="翻译设置" onClick={() => void chrome.runtime.openOptionsPage()}><Icon name="settings" /></button>
      </header>
      <div className="languages">
        <span>自动检测</span><Icon name="arrow" /><span>{settings && (languages[settings.targetLanguage] ?? settings.targetLanguage)}</span>
      </div>
      {pdf ? <section className="meta"><Icon name="layers" /> PDF 随滚动翻译<span>预读 2 页</span></section> : <section>
        <div className="meta">
          <Icon name="layers" />
          <span>{state === 'idle' ? '随滚动翻译' : state === 'waiting' ? '等待滚动' : state === 'paused' ? '已暂停' : state === 'error' ? '翻译中断' : state === 'complete' ? '全文已译' : '当前范围'}</span>
          <span>{state === 'idle' ? '预读 2 屏' : total ? done + ' / ' + total + ' 段' : '暂无正文'}</span>
        </div>
        {state !== 'idle' && <progress aria-label="当前阅读范围翻译进度" max={100} value={percent} />}
      </section>}
      {(error || status.error) && <div role="alert">{error || status.error}</div>}
      {pdf ? <footer><button className="primary" disabled={busy || !tabId} onClick={() => void openPdf()}>
        <Icon name="translate" />{pdf.protocol === 'file:' ? '选择本地 PDF' : '打开 PDF 双语阅读'}
      </button></footer> : <footer>
        <button className="primary" disabled={busy || !tabId || state === 'complete'} onClick={() => void run()}>
          <Icon name={active ? 'pause' : state === 'complete' ? 'done' : state === 'idle' ? 'translate' : 'play'} />
          {labels[state]}
        </button>
        <button className="restore" title="停止翻译并恢复原文" disabled={busy || !tabId || (state === 'idle' && !status.error)} onClick={() => void run(true)}>
          <Icon name="restore" />原文
        </button>
      </footer>}
      {!pdf && <button className="pdf-link" disabled={busy} onClick={() => void openPdf()}>打开本地 PDF</button>}
    </main>
  );
}

createRoot(document.getElementById('root')!).render(<Popup />);
