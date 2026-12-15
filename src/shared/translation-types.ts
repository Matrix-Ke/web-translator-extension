export type ProviderId = 'openai' | 'company' | 'deepseek';
export type RequestMode = 'chat-completions';

export interface ProviderProfile {
  id: ProviderId;
  name: string;
  baseUrl: string;
  apiKey: string;
  model: string;
  requestMode: RequestMode;
  customHeaders: Record<string, string>;
}

export interface TranslatorSettings {
  activeProvider: ProviderId;
  sourceLanguage: string;
  targetLanguage: string;
  bilingual: boolean;
  concurrency: 1 | 2 | 3;
  providers: Record<ProviderId, ProviderProfile>;
}

export interface TranslationUnit {
  id: string;
  text: string;
}

export interface TranslationResult {
  id: string;
  text: string;
}

export interface TranslationResponse {
  results: TranslationResult[];
  error?: string;
}

export type RuntimeMessage =
  | { type: 'TRANSLATE_TAB'; tabId: number }
  | { type: 'RESTORE_TAB'; tabId: number }
  | { type: 'TRANSLATE_UNITS'; requestId: string; units: TranslationUnit[]; refine?: boolean }
  | { type: 'TEST_PROVIDER'; provider: ProviderProfile }
  | { type: 'GET_SETTINGS' }
  | { type: 'SAVE_SETTINGS'; settings: TranslatorSettings };

export interface ReadingStatus {
  state: 'idle' | 'running' | 'waiting' | 'complete' | 'paused' | 'error';
  done: number;
  total: number;
  translated: number;
  error?: string;
}
