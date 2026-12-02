export const languagePreference = 'taller_language_choice';

export function preferredLanguage(): 'es' | 'en' | undefined {
  try {
    const language = localStorage.getItem(languagePreference);
    return language === 'es' || language === 'en' ? language : undefined;
  } catch {
    return undefined;
  }
}
