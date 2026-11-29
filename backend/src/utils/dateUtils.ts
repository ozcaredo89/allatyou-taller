/**
 * dateUtils.ts
 * Helpers de fecha anclados a la zona horaria America/Bogota (UTC-5).
 * Usan Intl.DateTimeFormat para ser correctos independientemente de la zona horaria
 * del servidor o del proceso en ejecución.
 */

export type TallerTimezone = 'America/Bogota' | 'Asia/Dubai';
const TZ: TallerTimezone = 'America/Bogota';

/** Formateador reutilizable: produce "YYYY-MM-DD" en zona Bogotá */
const bogotaFormatter = new Intl.DateTimeFormat('sv-SE', {
  timeZone: TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const dubaiFormatter = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Dubai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/**
 * Convierte un timestamp (ISO string, Date, o epoch ms) a "YYYY-MM-DD" en zona Bogotá.
 * Ejemplo: "2026-08-27T01:00:00Z" → "2026-08-26" (en UTC-5)
 */
export function toBogotaDateStr(input: string | Date | number, timezone: TallerTimezone = TZ): string {
  const d = input instanceof Date ? input : new Date(input);
  return (timezone === TZ ? bogotaFormatter : dubaiFormatter).format(d);
}

/**
 * Devuelve la fecha "hoy" en zona Bogotá como "YYYY-MM-DD".
 */
export function bogotaToday(base?: Date, timezone: TallerTimezone = TZ): string {
  return toBogotaDateStr(base ?? new Date(), timezone);
}

/**
 * Calcula el rango { startStr, endStr } en formato "YYYY-MM-DD" para el filtro dado,
 * en la zona del taller, con Bogotá como valor por defecto.
 */
export function getBogotaRange(
  filtro: 'hoy' | 'ayer' | 'semana' | 'mes',
  base?: Date, timezone: TallerTimezone = TZ
): { startStr: string; endStr: string } {
  const now = base ?? new Date();
  const endStr = toBogotaDateStr(now, timezone);

  if (filtro === 'hoy') {
    return { startStr: endStr, endStr };
  }

  if (filtro === 'ayer') {
    const yesterday = new Date(now);
    yesterday.setUTCDate(now.getUTCDate() - 1);
    // Restar 1 día al timestamp y reformat en Bogotá
    const d = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    const s = toBogotaDateStr(d, timezone);
    return { startStr: s, endStr: s };
  }

  if (filtro === 'semana') {
    // Semana calendario de lunes a domingo en zona Bogotá
    const todayBogota = toBogotaDateStr(now, timezone);
    const [year, month, day] = todayBogota.split('-').map(Number);
    const dt = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
    const dayOfWeek = dt.getUTCDay(); // 0 = Domingo, 1 = Lunes, ..., 6 = Sábado
    const diffToMonday = (dayOfWeek + 6) % 7;
    const mondayUTC = new Date(Date.UTC(year, month - 1, day - diffToMonday, 12, 0, 0));
    const sundayUTC = new Date(Date.UTC(year, month - 1, day - diffToMonday + 6, 12, 0, 0));
    return { startStr: toBogotaDateStr(mondayUTC, timezone), endStr: toBogotaDateStr(sundayUTC, timezone) };
  }

  // 'mes' → últimos 29 días + hoy = 30 días
  const d = new Date(now.getTime() - 29 * 24 * 60 * 60 * 1000);
  return { startStr: toBogotaDateStr(d, timezone), endStr };
}

/**
 * Convierte un par de fechas "YYYY-MM-DD" del taller a un rango de timestamps UTC
 * listo para filtros Supabase con .gte / .lt (límite superior exclusivo).
 *
 * America/Bogota = UTC-5 y Asia/Dubai = UTC+4 (ambas sin DST).
 * "YYYY-MM-DD 00:00 COT" = "YYYY-MM-DD 05:00:00.000Z"
 * El límite superior exclusivo es "endStr+1 día 05:00:00.000Z"
 */
export function bogotaDayBounds(startStr: string, endStr: string, timezone: TallerTimezone = TZ): {
  startISO: string;
  endExclusiveISO: string;
} {
  const offsetHours = timezone === 'Asia/Dubai' ? 4 : -5;
  const midnightUtc = (date: string) =>
    Date.parse(`${date}T00:00:00.000Z`) - offsetHours * 60 * 60 * 1000;
  return {
    startISO: new Date(midnightUtc(startStr)).toISOString(),
    endExclusiveISO: new Date(midnightUtc(endStr) + 24 * 60 * 60 * 1000).toISOString(),
  };
}
