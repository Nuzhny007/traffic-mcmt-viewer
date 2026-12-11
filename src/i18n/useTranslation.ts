import { useMemo } from 'react';

import { translate, type Language, type Translate } from './index';
import { useI18nStore } from '../store/i18nStore';

/**
 * Subscribes the component to the current language and returns a translator.
 * The returned function is stable until the language changes, so it is safe to
 * list in effect dependencies.
 */
export function useTranslation(): { language: Language; t: Translate } {
  const language = useI18nStore((state) => state.language);
  return useMemo(
    () => ({
      language,
      t: (key, params) => translate(language, key, params),
    }),
    [language],
  );
}
