import { LANGUAGES, type Language } from '../i18n';
import { useTranslation } from '../i18n/useTranslation';
import { useI18nStore } from '../store/i18nStore';

/**
 * Compact language selector rendered in the app header. The option labels stay
 * in their native language so a speaker can always find their own language.
 */
export function LanguageSwitcher() {
  const { t } = useTranslation();
  const language = useI18nStore((state) => state.language);
  const setLanguage = useI18nStore((state) => state.setLanguage);

  return (
    <label className="language-switcher" title={t('language.label')}>
      <span aria-hidden="true">🌐</span>
      <select
        value={language}
        aria-label={t('language.label')}
        onChange={(event) => setLanguage(event.target.value as Language)}
      >
        {LANGUAGES.map((option) => (
          <option key={option.id} value={option.id}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}
