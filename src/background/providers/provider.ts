import type { ProviderProfile, TranslationResult, TranslationUnit } from '../../shared/translation-types';

export interface TranslationOptions {
  refine?: boolean;
  signal?: AbortSignal;
  onFirstContent?: () => void;
}

export interface TranslationProvider {
  translate(provider: ProviderProfile, units: TranslationUnit[], sourceLanguage: string, targetLanguage: string, options?: TranslationOptions): Promise<TranslationResult[]>;
  test(provider: ProviderProfile): Promise<void>;
}

export class ProviderError extends Error {
  constructor(message: string, readonly retryable = false) {
    super(message);
    this.name = 'ProviderError';
  }
}
