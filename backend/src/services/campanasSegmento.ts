import { bogotaDayBounds, bogotaToday, TallerTimezone } from '../utils/dateUtils';

export interface Segmento {
  marcas?: string[];
  lineas?: string[];
  anio_min?: number;
  anio_max?: number;
  atendidos_desde?: string;
  atendidos_hasta?: string;
  sin_visita_desde?: string;
  servicio_contiene?: string;
}

export class CampanaError extends Error {
  constructor(public status: number, public code: string) { super(code); }
}

export function validarSegmento(input: unknown): Segmento {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new CampanaError(400, 'segmento_invalido');
  const raw = input as Record<string, unknown>;
  const result: Segmento = {};
  for (const key of ['marcas', 'lineas'] as const) {
    const value = raw[key];
    if (value === undefined) continue;
    if (!Array.isArray(value) || value.length > 20 || value.some(item => typeof item !== 'string' || !item.trim() || item.length > 80)) {
      throw new CampanaError(400, 'segmento_invalido');
    }
    if (value.length) result[key] = [...new Set(value.map(item => item.trim().toLowerCase()))];
  }
  for (const key of ['anio_min', 'anio_max'] as const) {
    const value = raw[key];
    if (value === undefined) continue;
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 1886 || value > 2100) throw new CampanaError(400, 'segmento_invalido');
    result[key] = value;
  }
  for (const key of ['atendidos_desde', 'atendidos_hasta', 'sin_visita_desde'] as const) {
    const value = raw[key];
    if (value === undefined) continue;
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new CampanaError(400, 'segmento_invalido');
    const date = new Date(value + 'T00:00:00Z');
    if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value || value < '1900-01-01' || value > '2100-12-31') {
      throw new CampanaError(400, 'segmento_invalido');
    }
    result[key] = value;
  }
  if (raw.servicio_contiene !== undefined) {
    if (typeof raw.servicio_contiene !== 'string' || raw.servicio_contiene.length > 100) throw new CampanaError(400, 'segmento_invalido');
    result.servicio_contiene = raw.servicio_contiene.trim();
  }
  if ((result.anio_min ?? 0) > (result.anio_max ?? Infinity) ||
      (result.atendidos_desde ?? '') > (result.atendidos_hasta ?? '9999')) throw new CampanaError(400, 'segmento_invalido');
  return result;
}

export function segmentoParams(empresa: string, filtros: Segmento, timezone: TallerTimezone) {
  const inicio = (fecha?: string) => fecha ? bogotaDayBounds(fecha, fecha, timezone).startISO : null;
  const fin = filtros.atendidos_hasta;
  return [
    empresa, filtros.marcas ?? null, filtros.lineas ?? null, filtros.anio_min ?? null, filtros.anio_max ?? null,
    inicio(filtros.atendidos_desde), fin ? bogotaDayBounds(fin, fin, timezone).endExclusiveISO : null,
    filtros.servicio_contiene || null, inicio(filtros.sin_visita_desde),
  ];
}

export function ultimos30Dias(timezone: TallerTimezone): Segmento {
  const hoy = bogotaToday(new Date(), timezone);
  const inicio = new Date(hoy + 'T00:00:00Z');
  inicio.setUTCDate(inicio.getUTCDate() - 29);
  return { atendidos_desde: inicio.toISOString().slice(0, 10), atendidos_hasta: hoy };
}

// Categorías cerradas para el resumen. El texto libre de las órdenes nunca sale al modelo.
const categoria = `CASE
  WHEN texto ~* 'aceite|oil change' THEN 'aceite'
  WHEN texto ~* 'freno|brake' THEN 'frenos'
  WHEN texto ~* 'alineaci|alignment' THEN 'alineacion'
  WHEN texto ~* 'diagn[oó]st|inspection' THEN 'diagnostico'
  WHEN texto ~* 'mantenimiento|maintenance' THEN 'mantenimiento'
END`;

// El CRM guarda las bajas en acepta_whatsapp; admite también no_contactar si existe.
export const clienteExcluidoSql = "(c.acepta_whatsapp IS NOT TRUE OR coalesce(to_jsonb(c)->>'no_contactar' = 'true', false))";

export const candidatos = `
vehiculos AS (
  SELECT v.id AS vehiculo_id, c.id AS cliente_id, c.nombre_completo AS nombre,
    CASE WHEN c.telefono ~ '[0-9]' THEN trim(c.telefono) END AS telefono, ${clienteExcluidoSql} AS excluido,
    trim(v.marca) AS marca, trim(v.linea) AS linea, v.modelo_anio,
    visita.fecha_ingreso, ${categoria} AS servicio
  FROM taller_vehiculos v
  JOIN taller_clientes c ON c.empresa_id = v.empresa_id AND c.id = v.cliente_id
  LEFT JOIN LATERAL (
    SELECT i.fecha_ingreso, detalle.texto FROM taller_ingresos i
    CROSS JOIN LATERAL (
      SELECT concat_ws(' ', i.motivo_visita, (
        SELECT string_agg(concat_ws(' ', item->>'descripcion', item->>'nombre'), ' ')
        FROM jsonb_array_elements(CASE WHEN jsonb_typeof(i.items_factura::jsonb) = 'array'
          THEN i.items_factura::jsonb ELSE '[]'::jsonb END) item
      )) AS texto
    ) detalle
    WHERE i.empresa_id = $1 AND i.vehiculo_id = v.id AND i.estado IS DISTINCT FROM 'cancelado'
      AND ($6::timestamptz IS NULL OR i.fecha_ingreso >= $6)
      AND ($7::timestamptz IS NULL OR i.fecha_ingreso < $7)
      AND ($8::text IS NULL OR strpos(lower(detalle.texto), lower($8)) > 0)
    ORDER BY i.fecha_ingreso DESC NULLS LAST, i.id LIMIT 1
  ) visita ON true
  WHERE v.empresa_id = $1
    AND ($2::text[] IS NULL OR lower(trim(v.marca)) = ANY($2))
    AND ($3::text[] IS NULL OR lower(trim(v.linea)) = ANY($3))
    AND ($4::int IS NULL OR v.modelo_anio >= $4)
    AND ($5::int IS NULL OR v.modelo_anio <= $5)
    AND (($6 IS NULL AND $7 IS NULL AND $8 IS NULL) OR visita.fecha_ingreso IS NOT NULL)
    AND ($9::timestamptz IS NULL OR NOT EXISTS (
      SELECT 1 FROM taller_vehiculos otro JOIN taller_ingresos i
        ON i.empresa_id = otro.empresa_id AND i.vehiculo_id = otro.id
      WHERE otro.empresa_id = $1 AND otro.cliente_id = c.id AND i.fecha_ingreso >= $9
        AND i.estado IS DISTINCT FROM 'cancelado'
    ))
)`;

export const segmentoCTE = `${candidatos}, clientes AS (
  SELECT DISTINCT ON (cliente_id) * FROM vehiculos ORDER BY cliente_id, fecha_ingreso DESC NULLS LAST, vehiculo_id
)`;

export const resumenSql = `WITH ${segmentoCTE}, elegibles AS (SELECT * FROM clientes WHERE NOT excluido AND telefono IS NOT NULL)
SELECT
  (SELECT count(*)::int FROM elegibles) AS total,
  (SELECT count(*)::int FROM clientes WHERE excluido) AS excluidos_no_contactar,
  (SELECT count(*)::int FROM clientes WHERE NOT excluido AND telefono IS NULL) AS sin_telefono,
  coalesce((SELECT jsonb_agg(row_to_json(m)) FROM (
    SELECT cliente_id, nombre, concat_ws(' ', nullif(marca, ''), nullif(linea, '')) AS vehiculo
    FROM elegibles ORDER BY cliente_id LIMIT 20
  ) m), '[]'::jsonb) AS muestra,
  jsonb_build_object(
    'marcas', coalesce((SELECT jsonb_agg(row_to_json(m)) FROM (
      SELECT min(marca) AS nombre, count(*)::int AS total FROM elegibles WHERE marca <> ''
      GROUP BY lower(marca) ORDER BY count(*) DESC, lower(marca) LIMIT 3
    ) m), '[]'::jsonb),
    'modelos', coalesce((SELECT jsonb_agg(row_to_json(m)) FROM (
      SELECT min(concat_ws(' ', marca, linea)) AS nombre, count(*)::int AS total FROM elegibles WHERE linea <> ''
      GROUP BY lower(marca), lower(linea) ORDER BY count(*) DESC, lower(marca), lower(linea) LIMIT 3
    ) m), '[]'::jsonb),
    'servicio', (SELECT servicio FROM elegibles WHERE servicio IS NOT NULL GROUP BY servicio ORDER BY count(*) DESC, servicio LIMIT 1)
  ) AS resumen`;

export const sugerenciasSql = `WITH ${candidatos}, grupos AS (
  SELECT DISTINCT ON (lower(marca), cliente_id) marca, cliente_id, servicio
  FROM vehiculos WHERE NOT excluido AND telefono IS NOT NULL AND marca <> ''
  ORDER BY lower(marca), cliente_id, fecha_ingreso DESC NULLS LAST, vehiculo_id
)
SELECT min(marca) AS marca, count(*)::int AS total,
  mode() WITHIN GROUP (ORDER BY servicio) FILTER (WHERE servicio IS NOT NULL) AS servicio
FROM grupos GROUP BY lower(marca) ORDER BY count(*) DESC, lower(marca) LIMIT 3`;
