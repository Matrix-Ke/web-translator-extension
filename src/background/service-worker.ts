import { getSettings, saveSettings } from '../shared/storage';
import { originPattern } from '../shared/url';
import type { RuntimeMessage } from '../shared/translation-types';
import { testProvider, translateUnits } from './translation-service';

async function ensureContentScript(tabId: number): Promise<void> {
  try {
    await chrome.tabs.sendMessage(tabId, { type: 'PING' });
  } catch {
    await chrome.scripting.executeScript({ target: { tabId }, files: ['assets/contentScript.js'] });
  }
}

async function runOnTab(tabId: number, type: 'TRANSLATE_PAGE' | 'RESTORE_PAGE'): Promise<{ ok: boolean; error?: string }> {
  try {
    await ensureContentScript(tabId);
    if (type === 'TRANSLATE_PAGE') {
      const { concurrency } = await getSettings();
      return await chrome.tabs.sendMessage(tabId, { type, concurrency });
    }
    return await chrome.tabs.sendMessage(tabId, { type });
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'Unable to access this page.' };
  }
}

chrome.runtime.onMessage.addListener((message: RuntimeMessage, _sender, sendResponse) => {
  if (message.type === 'GET_SETTINGS') {
    void getSettings().then((settings) => sendResponse(settings));
    return true;
  }
  if (message.type === 'SAVE_SETTINGS') {
    void saveSettings(message.settings).then(() => sendResponse({ ok: true }));
    return true;
  }
  if (message.type === 'TEST_PROVIDER') {
    void testProvider(message.provider)
      .then(() => sendResponse({ ok: true }))
      .catch((error: unknown) => sendResponse({ ok: false, error: error instanceof Error ? error.message : 'Connection test failed.' }));
    return true;
  }
  if (message.type === 'TRANSLATE_UNITS') {
    const tabId = _sender.tab?.id;
    const started = Date.now();
    // Progress events also keep an active stream from looking idle to the worker.
    const progress = tabId === undefined ? undefined : setInterval(() => {
      void chrome.tabs.sendMessage(tabId, {
        type: 'BATCH_PROGRESS', requestId: message.requestId,
        seconds: Math.floor((Date.now() - started) / 1000),
      }).catch(() => clearInterval(progress));
    }, 15_000);
    void translateUnits(message.units, message.refine)
      .then((results) => sendResponse({ results }))
      .catch((error: unknown) => sendResponse({ results: [], error: error instanceof Error ? error.message : 'Translation failed.' }))
      .finally(() => clearInterval(progress));
    return true;
  }
  if (message.type === 'TRANSLATE_TAB' || message.type === 'RESTORE_TAB') {
    const pageMessage = message.type === 'TRANSLATE_TAB' ? 'TRANSLATE_PAGE' : 'RESTORE_PAGE';
    void runOnTab(message.tabId, pageMessage).then(sendResponse);
    return true;
  }
  return false;
});

chrome.runtime.onMessageExternal?.addListener(() => false);

export async function requestApiOriginPermission(baseUrl: string): Promise<boolean> {
  const origin = originPattern(baseUrl);
  return chrome.permissions.request({ origins: [origin] });
}
