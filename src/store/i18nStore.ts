import { create } from 'zustand';

import { DEFAULT_LANGUAGE, isLanguage, type Language } from '../i18n';

/** localStorage key with the last interface language. */
export const LANGUAGE_STORAGE_KEY = 'trafficmcmt-language';
/** Optional URL override: `?lang=ru`. */
export const LANGUAGE_PARAM = 'lang';

function readUrlLanguage(search: string): Language | null {
  const raw = new URLSearchParams(search).get(LANGUAGE_PARAM);
  return isLanguage(raw) ? raw : null;
}

function readStoredLanguage(): Language | null {
  if (typeof window === 'undefined') {
    return null;
  }
  try {
    const raw = window.localStorage.getItem(LANGUAGE_STORAGE_KEY);
    return isLanguage(raw) ? raw : null;
  } catch {
    // Storage can be disabled by browser policy; the URL/default still works.
    return null;
  }
}

/**
 * URL wins over the saved preference, which wins over English. `search` is
 * injectable so the precedence can be tested without a browser.
 */
export function initialLanguage(search?: string): Language {
  const resolvedSearch =
    search ?? (typeof window !== 'undefined' ? window.location.search : '');
  return readUrlLanguage(resolvedSearch) ?? readStoredLanguage() ?? DEFAULT_LANGUAGE;
}

function applyDocumentLanguage(language: Language): void {
  if (typeof document !== 'undefined') {
    document.documentElement.lang = language;
  }
}

/**
 * If the page was opened with `?lang=`, keep the parameter in step with the
 * selector so a reload does not silently revert to the previous language.
 */
function syncUrlLanguage(language: Language): void {
  if (typeof window === 'undefined') {
    return;
  }
  const params = new URLSearchParams(window.location.search);
  if (!params.has(LANGUAGE_PARAM)) {
    return;
  }
  params.set(LANGUAGE_PARAM, language);
  const search = params.toString();
  const url = search
    ? `${window.location.pathname}?${search}`
    : window.location.pathname;
  window.history.replaceState(null, '', url);
}

export interface I18nState {
  language: Language;
  setLanguage: (language: Language) => void;
}

export const useI18nStore = create<I18nState>((set) => ({
  language: initialLanguage(),

  setLanguage: (language) => {
    try {
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(LANGUAGE_STORAGE_KEY, language);
      }
    } catch {
      // Storage can be disabled; the in-memory choice still applies.
    }
    applyDocumentLanguage(language);
    syncUrlLanguage(language);
    set({ language });
  },
}));

// Keep `<html lang>` in sync with the initial choice as well.
applyDocumentLanguage(useI18nStore.getState().language);
