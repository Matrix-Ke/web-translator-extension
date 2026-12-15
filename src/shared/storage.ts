import { DEFAULT_SETTINGS, mergeSettings } from './settings-schema';
import type { TranslatorSettings } from './translation-types';

const SETTINGS_KEY = 'translatorSettings';

export async function getSettings(): Promise<TranslatorSettings> {
  if (typeof chrome === 'undefined' || !chrome.storage?.local) return DEFAULT_SETTINGS;
  const stored = await chrome.storage.local.get(SETTINGS_KEY);
  return mergeSettings(stored[SETTINGS_KEY] as Partial<TranslatorSettings> | undefined);
}

export async function saveSettings(settings: TranslatorSettings): Promise<void> {
  if (typeof chrome === 'undefined' || !chrome.storage?.local) return;
  await chrome.storage.local.set({ [SETTINGS_KEY]: settings });
}

export async function updateSettings(patch: Partial<TranslatorSettings>): Promise<TranslatorSettings> {
  const next = mergeSettings({ ...(await getSettings()), ...patch });
  await saveSettings(next);
  return next;
}
