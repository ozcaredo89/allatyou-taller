import { createContext, useContext } from 'react';

export interface Regional {
  timezone: 'America/Bogota' | 'Asia/Dubai';
  locale: 'es-CO' | 'en-AE';
  moneda: 'COP' | 'AED';
}

export const regionalDefaults: Regional = { timezone: 'America/Bogota', locale: 'es-CO', moneda: 'COP' };

export function parseRegional(value: unknown): Regional | undefined {
  if (!value || typeof value !== 'object') return;
  const { timezone, locale, moneda } = value as Record<string, unknown>;
  if ((timezone !== 'America/Bogota' && timezone !== 'Asia/Dubai') ||
      (locale !== 'es-CO' && locale !== 'en-AE') ||
      (moneda !== 'COP' && moneda !== 'AED')) return;
  return { timezone, locale, moneda };
}

export const RegionalContext = createContext({
  regional: regionalDefaults,
  regionalReady: true,
  setRegional: (_regional: Regional) => {},
});

export const useRegional = () => useContext(RegionalContext);

export function regionalFormat(regional: Regional, maximumFractionDigits?: number) {
  const { locale, moneda: currency, timezone: timeZone } = regional;
  const money = new Intl.NumberFormat(locale, { style: 'currency', currency, minimumFractionDigits: 0, maximumFractionDigits });
  const date = new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeZone });
  const dateTime = new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeStyle: 'short', timeZone });
  return { money: money.format, date: date.format, dateTime: dateTime.format };
}
