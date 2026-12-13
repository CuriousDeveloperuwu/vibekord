import { describe, expect, test } from 'bun:test';
import {
  detectLanguage,
  SUPPORTED_LOCALES
} from '../statics/supported-locales';

describe('shared locale selection', () => {
  test('preserves every supported locale and its canonical casing', () => {
    for (const locale of SUPPORTED_LOCALES) {
      expect(detectLanguage([locale])).toBe(locale);
      expect(detectLanguage([locale.toUpperCase()])).toBe(locale);
    }
  });

  test('chooses the supported Portuguese variant', () => {
    expect(detectLanguage(['pt-BR'])).toBe('pt-BR');
    expect(detectLanguage(['pt-PT'])).toBe('pt-BR');
    expect(detectLanguage(['pt'])).toBe('pt-BR');
  });

  test('falls back to the supported base language for regional tags', () => {
    expect(detectLanguage(['zh-Hans-CN'])).toBe('zh');
    expect(detectLanguage(['es-MX'])).toBe('es');
    expect(detectLanguage(['tr-TR'])).toBe('tr');
  });

  test('honors browser preference order, skipping unsupported locales', () => {
    expect(detectLanguage(['de-DE', 'pt-PT', 'en-US'])).toBe('pt-BR');
    expect(detectLanguage(['en-US', 'pt-BR'])).toBe('en');
  });

  test('uses English only when there is no supported candidate', () => {
    expect(detectLanguage(['de-DE', 'ja-JP'])).toBe('en');
    expect(detectLanguage([])).toBe('en');
  });
});
