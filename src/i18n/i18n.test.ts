import { describe, expect, it } from 'vitest';

import { classLabel } from '../domain/classes';
import { initialLanguage, useI18nStore } from '../store/i18nStore';
import { en } from './en';
import { isLanguage, MESSAGES, translate, type Translate } from './index';
import { ru } from './ru';

describe('translations', () => {
  it('keeps the same keys in every catalogue', () => {
    expect(Object.keys(ru).sort()).toEqual(Object.keys(en).sort());
  });

  it('has no empty strings', () => {
    for (const language of ['en', 'ru'] as const) {
      for (const [key, value] of Object.entries(MESSAGES[language])) {
        expect(value.trim(), `${language}.${key}`).not.toBe('');
      }
    }
  });

  it('defaults to English', () => {
    expect(translate('en', 'metric.tracks')).toBe('Tracks');
  });

  it('interpolates placeholders', () => {
    expect(translate('en', 'track.title', { id: 42 })).toBe('Track #42');
    expect(translate('ru', 'track.title', { id: 42 })).toBe('Трек #42');
  });

  it('leaves unknown placeholders intact', () => {
    expect(translate('en', 'track.title', {})).toBe('Track #{id}');
  });

  it('recognises supported languages', () => {
    expect(isLanguage('en')).toBe(true);
    expect(isLanguage('ru')).toBe(true);
    expect(isLanguage('de')).toBe(false);
    expect(isLanguage(null)).toBe(false);
  });
});

describe('language store', () => {
  it('reads ?lang= from the URL', () => {
    expect(initialLanguage('?lang=ru')).toBe('ru');
    expect(initialLanguage('?lang=en')).toBe('en');
  });

  it('falls back to English for a missing or unsupported value', () => {
    expect(initialLanguage('?lang=de')).toBe('en');
    expect(initialLanguage('')).toBe('en');
  });

  it('updates the active language', () => {
    useI18nStore.getState().setLanguage('ru');
    expect(useI18nStore.getState().language).toBe('ru');

    useI18nStore.getState().setLanguage('en');
    expect(useI18nStore.getState().language).toBe('en');
  });
});

describe('classLabel', () => {
  const t: Translate = (key, params) => translate('en', key, params);

  it('localises known classes', () => {
    expect(classLabel('car', t)).toBe('Car');
    expect(classLabel('person', t)).toBe('Pedestrian');
  });

  it('keeps unknown class names', () => {
    expect(classLabel('ufo', t)).toBe('ufo');
  });
});
