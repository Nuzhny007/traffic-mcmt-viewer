import { en, type MessageKey, type Messages } from './en';
import { ru } from './ru';

export type { MessageKey, Messages };

export type Language = 'en' | 'ru';

export interface LanguageOption {
  id: Language;
  /** Native name, shown unchanged in the selector. */
  label: string;
}

export const LANGUAGES: readonly LanguageOption[] = [
  { id: 'en', label: 'English' },
  { id: 'ru', label: 'Русский' },
];

/** English is the default for the primary audience. */
export const DEFAULT_LANGUAGE: Language = 'en';

export const MESSAGES: Record<Language, Messages> = { en, ru };

export type TranslateParams = Record<string, string | number>;
export type Translate = (key: MessageKey, params?: TranslateParams) => string;

export function isLanguage(value: string | null | undefined): value is Language {
  return value === 'en' || value === 'ru';
}

/**
 * Looks up `key` in the selected catalogue and fills `{name}` placeholders.
 * Falls back to English (then to the key itself) so a missing translation can
 * never render an empty control.
 */
export function translate(
  language: Language,
  key: MessageKey,
  params?: TranslateParams,
): string {
  const template = MESSAGES[language]?.[key] ?? en[key] ?? key;
  if (!params) {
    return template;
  }
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : match,
  );
}
