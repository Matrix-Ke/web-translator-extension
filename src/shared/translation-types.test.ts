import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, mergeSettings, providerIsConfigured } from './settings-schema';

 describe('settings schema', () => {
  it('keeps both provider defaults when merging partial settings', () => {
    const settings = mergeSettings({ activeProvider: 'company', providers: { company: { baseUrl: 'https://example.test', apiKey: 'secret', model: 'company-model' } } as never });
    expect(settings.activeProvider).toBe('company');
    expect(settings.providers.openai.baseUrl).toBe(DEFAULT_SETTINGS.providers.openai.baseUrl);
    expect(settings.providers.deepseek.apiKey).toBe('');
    expect(settings.providers.deepseek.model).toBe('deepseek-flash');
    expect(settings.concurrency).toBe(2);
    expect(settings.providers.company.model).toBe('company-model');
  });

  it('requires endpoint, key, and model before making a request', () => {
    expect(providerIsConfigured(DEFAULT_SETTINGS.providers.openai)).toBe(false);
    expect(providerIsConfigured({ ...DEFAULT_SETTINGS.providers.openai, apiKey: 'key' })).toBe(true);
  });
});
