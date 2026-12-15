import { useEffect, useMemo, useState, type ReactElement } from 'react';
import { createRoot } from 'react-dom/client';
import '../shared/styles.css';
import { DEFAULT_SETTINGS, providerLabel, providerIsConfigured } from '../shared/settings-schema';
import type { ProviderId, ProviderProfile, TranslatorSettings } from '../shared/translation-types';
import { benchmark, companyModels } from './diagnostics';
import { originPattern } from '../shared/url';

function Options(): ReactElement {
  const [settings, setSettings] = useState<TranslatorSettings>(DEFAULT_SETTINGS);
  const [activeProvider, setActiveProvider] = useState<ProviderId>('openai');
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string }>();
  const [busy, setBusy] = useState(true);
  const [models, setModels] = useState<string[]>([]);
  const [runs, setRuns] = useState<Awaited<ReturnType<typeof benchmark>>[]>([]);
  const [task, setTask] = useState('');
  const provider = settings.providers[activeProvider];

  useEffect(() => {
    chrome.runtime.sendMessage({ type: 'GET_SETTINGS' }).then((value: TranslatorSettings) => {
      setSettings(value);
      setActiveProvider(value.activeProvider);
      setBusy(false);
    });
  }, []);

  const configured = useMemo(() => providerIsConfigured(provider), [provider]);

  function updateProvider(patch: Partial<ProviderProfile>): void {
    if (patch.baseUrl !== undefined || patch.apiKey !== undefined) setModels([]);
    setNotice(undefined);
    setSettings((current) => ({ ...current, providers: { ...current.providers, [activeProvider]: { ...current.providers[activeProvider], ...patch } } }));
  }

  async function save(): Promise<void> {
    setBusy(true);
    setTask('save');
    setNotice(undefined);
    try {
      if (provider.baseUrl.trim()) {
        const origin = originPattern(provider.baseUrl);
        const granted = await chrome.permissions.request({ origins: [origin] });
        if (!granted) throw new Error('Network permission was not granted for this API host.');
      }
      // Testing a model on another tab must not overwrite that saved profile.
      const saved: TranslatorSettings = await chrome.runtime.sendMessage({ type: 'GET_SETTINGS' });
      const next = { ...settings, activeProvider, providers: { ...saved.providers, [activeProvider]: provider } };
      await chrome.runtime.sendMessage({ type: 'SAVE_SETTINGS', settings: next });
      setSettings(current => ({ ...current, activeProvider }));
      setNotice({ type: 'success', text: '当前服务和翻译设置已保存。' });
    } catch (error) {
      setNotice({ type: 'error', text: error instanceof Error ? error.message : 'Could not save settings.' });
    } finally {
      setBusy(false);
      setTask('');
    }
  }

  async function testConnection(action: 'test' | 'benchmark' | 'models' = 'test'): Promise<void> {
    setTask(action);
    setBusy(true);
    setNotice(undefined);
    try {
      if (provider.baseUrl.trim()) {
        const granted = await chrome.permissions.request({ origins: [originPattern(provider.baseUrl)] });
        if (!granted) throw new Error('Network permission was not granted for this API host.');
      }
      if (action === 'models') {
        const ids = await companyModels(provider);
        setModels(ids);
        setNotice({type:'success', text: `已加载 ${ids.length} 个模型。请从下拉列表选择，GLM 排在前面。`});
        return;
      }
      if (action === 'benchmark') {
        const run = await benchmark(provider);
        setRuns(previous => [run, ...previous].slice(0, 8));
        return;
      }
      const result = await chrome.runtime.sendMessage({ type: 'TEST_PROVIDER', provider });
      if (!result?.ok) throw new Error(result?.error ?? 'Connection test failed.');
      setNotice({ type: 'success', text: 'Connection succeeded.' });
    } catch (error) {
      setNotice({ type: 'error', text: error instanceof Error ? error.message : 'Connection test failed.' });
    } finally {
      setBusy(false);
      setTask('');
    }
  }

  return (
    <main className="app-shell" style={{ maxWidth: 920, margin: '0 auto', padding: '48px 24px 70px' }}>
      <div className="eyebrow">Extension settings</div>
      <h1 className="brand" style={{ fontSize: 42, margin: '7px 0 8px' }}>Web Translator</h1>
      <p className="muted" style={{ maxWidth: 620, lineHeight: 1.6, marginTop: 0 }}>分别配置 OpenAI、公司接口和 DeepSeek。测速使用当前输入的模型，点击 Save settings 后切换网页翻译服务。</p>
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(220px, .7fr) minmax(0, 1.5fr)', gap: 18, marginTop: 28 }}>
        <aside className="card" style={{ padding: 14, alignSelf: 'start' }}>
          <div className="eyebrow" style={{ padding: '4px 10px 10px' }}>Providers</div>
          {(['openai', 'company', 'deepseek'] as ProviderId[]).map((id) => (
            <button disabled={busy} key={id} onClick={() => { setActiveProvider(id); setNotice(undefined); }} style={{ display: 'block', width: '100%', textAlign: 'left', border: 0, borderRadius: 10, padding: '13px 12px', background: activeProvider === id ? '#e6f3e9' : 'transparent', color: '#172026' }}>
              <strong>{providerLabel(id)}</strong>
              <span className="muted" style={{ display: 'block', fontSize: 12, marginTop: 4 }}>{providerIsConfigured(settings.providers[id]) ? 'Configured' : 'Needs setup'}</span>
            </button>
          ))}
        </aside>
        <section className="card" style={{ padding: 24 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 16, alignItems: 'start' }}>
            <div><div className="eyebrow">Provider profile</div><h2 style={{ margin: '5px 0 0', fontFamily: 'Space Grotesk, sans-serif' }}>{providerLabel(activeProvider)}</h2></div>
            <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13, fontWeight: 700 }}><input type="radio" checked={settings.activeProvider === activeProvider} onChange={() => setSettings((current) => ({ ...current, activeProvider }))} /> Use this provider</label>
          </div>
          <fieldset disabled={busy} style={{ display: 'grid', gap: 16, marginTop: 24, padding: 0, border: 0, minWidth: 0 }}>
            <div className="field"><label htmlFor="baseUrl">Base URL</label><input id="baseUrl" readOnly={activeProvider === 'deepseek'} value={provider.baseUrl} placeholder="https://api.example.com/v1" onChange={(event) => updateProvider({ baseUrl: event.target.value })} /><span className="muted" style={{ fontSize: 12 }}>The adapter calls <code>/chat/completions</code>. Use your company Base URL if it follows the OpenAI-compatible format.</span></div>
            <div className="field"><label htmlFor="apiKey">API Key</label><input id="apiKey" type="password" autoComplete="off" value={provider.apiKey} placeholder="sk-…" onChange={(event) => updateProvider({ apiKey: event.target.value })} /><span className="muted" style={{ fontSize: 12 }}>Stored in <code>chrome.storage.local</code>; never synced or written to page content.</span></div>
            <div className="field"><label htmlFor="model">Model</label><input id="model" value={provider.model} placeholder="Model ID" onChange={(event) => updateProvider({ model: event.target.value })} />
              {activeProvider === 'company' && <>
                <button className="secondary-button" disabled={!provider.baseUrl.trim() || !provider.apiKey.trim()} onClick={() => void testConnection('models')}>{task === 'models' ? '正在读取…' : '获取公司模型列表'}</button>
                {models.length > 0 && <select aria-label="公司模型列表" value={models.includes(provider.model) ? provider.model : ''} onChange={event => updateProvider({ model: event.target.value })}>
                  <option value="" disabled>选择网关模型</option>
                  {models.map(id => <option key={id}>{id}</option>)}
                </select>}
              </>}
              {activeProvider === 'deepseek' && <span className="muted" style={{fontSize:12}}>默认使用 deepseek-flash。全文翻译关闭思考模式，点击段落「精翻」时开启。请使用 <a href="https://platform.deepseek.com/api_keys" target="_blank" rel="noreferrer">DeepSeek 官方密钥</a>，网页正文将发往 DeepSeek。</span>}
            </div>
            <div className="field"><label htmlFor="concurrency">同时翻译的批次数</label>
              <select id="concurrency" value={settings.concurrency} onChange={event => setSettings({...settings, concurrency: Number(event.target.value) as TranslatorSettings['concurrency']})}>
                <option value="1">1 · 串行，适合限流接口</option><option value="2">2 · 默认</option><option value="3">3 · 适合高吞吐接口</option>
              </select>
            </div>
            <div className="field"><label htmlFor="targetLanguage">Target language</label><select id="targetLanguage" value={settings.targetLanguage} onChange={(event) => setSettings((current) => ({ ...current, targetLanguage: event.target.value }))}><option>Chinese (Simplified)</option><option>English</option><option>Japanese</option><option>Korean</option><option>French</option><option>German</option><option>Spanish</option></select></div>
            <label style={{ display: 'flex', gap: 9, alignItems: 'center', fontSize: 13, fontWeight: 600 }}><input type="checkbox" checked={settings.bilingual} onChange={(event) => setSettings((current) => ({ ...current, bilingual: event.target.checked }))} /> Show original text together with the translation</label>
          </fieldset>
          <section style={{ margin: '18px 0', padding: 14, borderRadius: 10, background: '#f1f5ef' }}>
            <button className="secondary-button" disabled={busy || !configured} onClick={() => void testConnection('benchmark')}>{task === 'benchmark' ? '正在翻译样文…' : '样文测速'}</button>
            <p className="muted" style={{ fontSize: 12 }}>每次发送同一组英文样文，翻译成简体中文，可能产生 API 费用。无需保存，不发送当前网页。记录仅在此页面保留。</p>
            {runs.map((run, index) => <details key={index} style={{fontSize:13, padding:'6px 0', overflowWrap:'anywhere'}}>
              <summary style={{cursor:'pointer'}}>{run.provider} · {run.model} ｜ {run.first === undefined ? '非流式' : `首次输出 ${(run.first / 1000).toFixed(2)} 秒`} ｜ 总计 {(run.total / 1000).toFixed(2)} 秒</summary>
              <p>原文共 {run.length} 字符。首段译文如下。</p><p>{run.preview}</p>
            </details>)}
          </section>
          {notice && <div className={`notice ${notice.type}`} style={{ marginTop: 18 }}>{notice.text}</div>}
          <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 24 }}><button className="secondary-button" disabled={busy || !configured} onClick={() => void testConnection()}>{task === 'test' ? 'Testing…' : 'Test connection'}</button><button className="primary-button" disabled={busy} onClick={() => void save()}>{task === 'save' ? 'Saving…' : 'Save settings'}</button></div>
        </section>
      </div>
      <p className="muted" style={{ marginTop: 22, fontSize: 12, lineHeight: 1.6 }}>Privacy note: page text is sent to the selected provider only when you start a translation. Check your company policy and provider terms before sending confidential content.</p>
    </main>
  );
}

createRoot(document.getElementById('root')!).render(<Options />);
