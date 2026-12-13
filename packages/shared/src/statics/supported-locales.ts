export const SUPPORTED_LOCALES = [
  'en',
  'cs',
  'es',
  'fr',
  'it',
  'ru',
  'zh',
  'pt-BR',
  'tr'
];

export type TLocale = (typeof SUPPORTED_LOCALES)[number];

export const DEFAULT_LOCALE: TLocale = 'en';

const getLanguage = (locale: string) => {
  const [language] = locale.toLowerCase().split('-');

  return language;
};

export const detectLanguage = (candidates: readonly string[]): TLocale => {
  for (const candidate of candidates) {
    const exact = SUPPORTED_LOCALES.find(
      (locale) => locale.toLowerCase() === candidate.toLowerCase()
    );

    if (exact) {
      return exact;
    }

    const candidateLanguage = getLanguage(candidate);

    const sameLanguage = SUPPORTED_LOCALES.find(
      (locale) => getLanguage(locale) === candidateLanguage
    );

    if (sameLanguage) {
      return sameLanguage;
    }
  }

  return DEFAULT_LOCALE;
};
