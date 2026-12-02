import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import { languagePreference, preferredLanguage } from './utils/languagePreference';
export { preferredLanguage } from './utils/languagePreference';

import translationES from './locales/es/translation.json';
import translationEN from './locales/en/translation.json';

const resources = {
  es: {
    translation: translationES
  },
  en: {
    translation: translationEN
  }
};

export function chooseLanguage(language: 'es' | 'en') {
  try {
    localStorage.setItem(languagePreference, language);
  } catch {
    // Language still works without browser storage.
  }
  return i18n.changeLanguage(language);
}

i18n.on('languageChanged', (language) => {
  if (typeof document !== 'undefined') document.documentElement.lang = language;
});

i18n
  .use(initReactI18next)
  .init({
    resources,
    lng: preferredLanguage() ?? 'es',
    supportedLngs: ['es', 'en'],
    fallbackLng: "es",
    interpolation: {
      escapeValue: false // no es necesario para react ya que escapa por defecto
    }
  });

export default i18n;

export function displayLocale() {
  return i18n.resolvedLanguage === 'en' ? 'en-US' : 'es-CO';
}

export function localizedApiError(message: unknown, fallback: string) {
  if (typeof message === 'string' && message.startsWith('caja_')) return i18n.t('ui.Caja.' + message.slice(5), { defaultValue: fallback });
  return i18n.resolvedLanguage === 'es' && typeof message === 'string' && message.trim()
    ? message
    : fallback;
}
