import type { ProviderId, ProviderProfile, TranslatorSettings } from './translation-types';

export const DEFAULT_SETTINGS: TranslatorSettings = {
  activeProvider: 'openai',
  sourceLanguage: 'auto',
  targetLanguage: 'Chinese (Simplified)',
  bilingual: true,
  concurrency: 2,
  providers: {
    openai: {
      id: 'openai',
      name: 'OpenAI',
      baseUrl: 'https://api.openai.com/v1',
      apiKey: '',
      model: 'gpt-4o-mini',
      requestMode: 'chat-completions',
      customHeaders: {},
    },
    deepseek: {
      id: 'deepseek',
      name: 'DeepSeek',
      baseUrl: 'https://api.deepseek.com',
      apiKey: '',
      model: 'deepseek-flash',
      requestMode: 'chat-completions',
      customHeaders: {},
    },
    company: {
      id: 'company',
      name: 'Company API',
      baseUrl: '',
      apiKey: '',
      model: '',
      requestMode: 'chat-completions',
      customHeaders: {},
    },
  },
};

export function mergeSettings(value: Partial<TranslatorSettings> | undefined): TranslatorSettings {
  const providers = (value?.providers ?? {}) as Partial<TranslatorSettings['providers']>;
  return {
    ...DEFAULT_SETTINGS,
    ...value,
    providers: {
      openai: { ...DEFAULT_SETTINGS.providers.openai, ...providers.openai, customHeaders: { ...providers.openai?.customHeaders } },
      deepseek: { ...DEFAULT_SETTINGS.providers.deepseek, apiKey: providers.deepseek?.apiKey ?? '', model: providers.deepseek?.model ?? DEFAULT_SETTINGS.providers.deepseek.model },
      company: { ...DEFAULT_SETTINGS.providers.company, ...providers.company, customHeaders: { ...providers.company?.customHeaders } },
    },
  };
}

export function providerIsConfigured(provider: ProviderProfile): boolean {
  return Boolean(provider.baseUrl.trim() && provider.apiKey.trim() && provider.model.trim());
}

export function providerLabel(id: ProviderId): string {
  return DEFAULT_SETTINGS.providers[id].name;
}
