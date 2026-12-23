import { createHash } from 'node:crypto';
import type { Client, Pool } from 'pg';
import { supabase } from '../config/supabase';
import { seguimientoDbSiConfigurada } from '../config/seguimientoDb';
import { TallerTimezone, bogotaDayBounds, toBogotaDateStr } from '../utils/dateUtils';
import { obtenerVentanaConsultaGastos } from '../utils/gastosProrrateo';

export interface HuellaFinanzas {
  /** Huella base de ingresos, bitácora y timezone (sin mostrador) */
  hashIngresosBase: string;
  /** Huella base completa (ingresos + bitácora + gastos + recurrentes + categorías + timezone) */
  hashTotalBase: string;
  timezone: TallerTimezone;
}

interface CacheEntry<T> {
  hash: string;
  value: T;
  venceEn: number;
}

const MAX_CACHE_ENTRIES = 250;
/** Tope de antigüedad por si algún cambio no altera la huella. */
const CACHE_TTL_MS = 10 * 60 * 1000;
const reportesFinanzasCache = new Map<string, CacheEntry<any>>();
const promedioHistoricoCache = new Map<string, CacheEntry<number>>();

function setBoundedCache<T>(cache: Map<string, CacheEntry<T>>, key: string, hash: string, value: T): void {
  if (cache.has(key)) {
    cache.delete(key);
  } else if (cache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey !== undefined) cache.delete(oldestKey);
  }
  cache.set(key, { hash, value, venceEn: Date.now() + CACHE_TTL_MS });
}

export function buildReportesCacheKey(empresaId: string, startStr: string, endStr: string, hoyStr: string): string {
  return `${empresaId}|${startStr}|${endStr}|${hoyStr}`;
}

export function getFinanzasReportCache<T>(key: string, hash: string): T | null {
  const entry = reportesFinanzasCache.get(key);
  if (!entry || entry.hash !== hash || Date.now() >= entry.venceEn) return null;
  // Refresh LRU order
  reportesFinanzasCache.delete(key);
  reportesFinanzasCache.set(key, entry);
  return entry.value as T;
}

export function setFinanzasReportCache<T>(key: string, hash: string, value: T): void {
  setBoundedCache(reportesFinanzasCache, key, hash, value);
}

export function getPromedioHistoricoCache(empresaId: string, hashIngresos: string): number | null {
  const entry = promedioHistoricoCache.get(empresaId);
  if (!entry || entry.hash !== hashIngresos || Date.now() >= entry.venceEn) return null;
  return entry.value;
}

export function setPromedioHistoricoCache(empresaId: string, hashIngresos: string, value: number): void {
  setBoundedCache(promedioHistoricoCache, empresaId, hashIngresos, value);
}

export function clearFinanzasCacheForTests(): void {
  reportesFinanzasCache.clear();
  promedioHistoricoCache.clear();
}

export function hashPartes(parts: Array<string | number | null | undefined>): string {
  return createHash('sha1')
    .update(parts.map((p) => String(p ?? '')).join('|'))
    .digest('hex');
}

export function calcularPromedioDiarioDesdeResumen(
  ordenesPorDia: Array<{ dia: string; total_dia: number }>,
  ventasMostrador: Array<{ fecha: string; ingreso: string | number }>,
): number {
  let totalHistorico = 0;
  const diasUnicos = new Set<string>();

  for (const row of ordenesPorDia) {
    const monto = Number(row.total_dia || 0);
    if (monto <= 0) continue;
    totalHistorico += monto;
    diasUnicos.add(row.dia);
  }

  for (const venta of ventasMostrador) {
    const monto = Number(venta.ingreso || 0);
    if (monto <= 0) continue;
    totalHistorico += monto;
    diasUnicos.add(venta.fecha);
  }

  return diasUnicos.size > 0 ? totalHistorico / diasUnicos.size : 0;
}

/**
 * Obtiene una huella ligera en una sola consulta SQL para detectar cambios en
 * ingresos entregados, bitácora de entregas, gastos, plantillas recurrentes o categorías.
 * Gastos, plantillas y categorías se comparan por contenido: no todas sus escrituras
 * actualizan `updated_at`. Si el resumen usa una columna nueva, agregarla aquí.
 */
export async function obtenerHuellaFinanzas(
  empresaId: string,
  db: Pick<Pool | Client, 'query'> | undefined = seguimientoDbSiConfigurada(),
): Promise<HuellaFinanzas | null> {
  if (!db) return null;

  const { rows } = await db.query<{
    ing_sig: string;
    bit_sig: string;
    gas_sig: string;
    rec_sig: string;
    cat_sig: string;
    tz: string | null;
  }>(
    `SELECT
       (SELECT COUNT(*)::text || ':' || COALESCE(MAX(updated_at)::text, '')
          FROM taller_ingresos
         WHERE empresa_id = $1 AND estado = 'entregado') AS ing_sig,
       (SELECT COUNT(*)::text || ':' || COALESCE(MAX(created_at)::text, '')
          FROM taller_ingresos_bitacora
         WHERE empresa_id = $1 AND tipo_evento = 'entrega') AS bit_sig,
       (SELECT md5(COALESCE(string_agg(jsonb_build_array(
                 id, fecha, monto, descripcion, tipo, categoria_id, plantilla_id,
                 ingreso_id, item_id, periodo_desde, periodo_hasta)::text, ',' ORDER BY id), ''))
          FROM taller_gastos
         WHERE empresa_id = $1) AS gas_sig,
       (SELECT md5(COALESCE(string_agg(jsonb_build_array(
                 id, nombre, categoria_id, monto_estimado, activa, frecuencia, dia_del_mes, dia_semana,
                 fecha_inicio, fecha_fin, calendario_pago, calendario_desde, ultimo_registro)::text, ',' ORDER BY id), ''))
          FROM taller_gastos_recurrentes
         WHERE empresa_id = $1) AS rec_sig,
       (SELECT md5(COALESCE(string_agg(jsonb_build_array(id, nombre, color, icono)::text, ',' ORDER BY id), ''))
          FROM taller_categorias_gastos
         WHERE empresa_id = $1) AS cat_sig,
       (SELECT timezone FROM taller_empresas WHERE id = $1) AS tz`,
    [empresaId],
  );

  const row = rows[0];
  if (!row) return null;

  const timezone: TallerTimezone = row.tz === 'Asia/Dubai' ? 'Asia/Dubai' : 'America/Bogota';
  const hashIngresosBase = hashPartes([timezone, row.ing_sig, row.bit_sig]);
  const hashTotalBase = hashPartes([hashIngresosBase, row.gas_sig, row.rec_sig, row.cat_sig]);

  return { hashIngresosBase, hashTotalBase, timezone };
}

/**
 * Calcula en PostgreSQL el total histórico agrupado por día de primera entrega,
 * evitando transferir miles de filas JSONB `items_factura` por HTTP.
 */
export async function obtenerIngresosHistoricosPorDia(
  empresaId: string,
  timezone: TallerTimezone,
): Promise<Array<{ dia: string; total_dia: number }> | null> {
  const db = seguimientoDbSiConfigurada();
  if (!db) return null;

  const { rows } = await db.query<{ dia: string; total_dia: number }>(
    `WITH primeras_entregas AS (
       SELECT
         ingreso_id,
         to_char((MIN(created_at) AT TIME ZONE $2), 'YYYY-MM-DD') AS dia_entrega
       FROM taller_ingresos_bitacora
       WHERE empresa_id = $1 AND tipo_evento = 'entrega'
       GROUP BY ingreso_id
     ),
     ordenes_historicas AS (
       SELECT
         COALESCE(pe.dia_entrega, to_char((i.updated_at AT TIME ZONE $2), 'YYYY-MM-DD')) AS dia,
         COALESCE((
           SELECT SUM(COALESCE((elem->>'total')::numeric, 0))
           FROM jsonb_array_elements(
             CASE WHEN jsonb_typeof(i.items_factura) = 'array' THEN i.items_factura ELSE '[]'::jsonb END
           ) AS elem
         ), 0) AS total
       FROM taller_ingresos i
       LEFT JOIN primeras_entregas pe ON pe.ingreso_id = i.id
       WHERE i.empresa_id = $1 AND i.estado = 'entregado'
     )
     SELECT
       dia,
       SUM(total)::float8 AS total_dia
     FROM ordenes_historicas
     WHERE total > 0
     GROUP BY dia`,
    [empresaId, timezone],
  );

  return rows;
}

export async function paginas(query: any) {
  const rows: any[] = [];
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await query.range(offset, offset + 499);
    if (error) throw error;
    rows.push(...data);
    if (data.length < 500) return rows;
  }
}
async function fetchIngresosEnChunks(empresaId: string, ids: string[], selectCols: string): Promise<any[]> {
  if (ids.length === 0) return [];
  const CHUNK_SIZE = 100;
  const results: any[] = [];
  for (let i = 0; i < ids.length; i += CHUNK_SIZE) {
    const chunk = ids.slice(i, i + CHUNK_SIZE);
    const { data, error } = await supabase
      .from('taller_ingresos')
      .select(selectCols)
      .eq('empresa_id', empresaId)
      .eq('estado', 'entregado')
      .in('id', chunk);

    if (error) {
      console.error('[fetchIngresosEnChunks] Error consultando lote de ingresos:', error.message);
      throw error;
    }
    if (data) results.push(...data);
  }
  return results;
}

async function fetchBitacoraIdsEnRango(
  empresaId: string,
  startISO: string,
  endExclusiveISO: string,
): Promise<string[]> {
  const ids: string[] = [];
  let offset = 0;
  const PAGE_SIZE = 1000;
  let hasMore = true;

  while (hasMore) {
    const { data, error } = await supabase
      .from('taller_ingresos_bitacora')
      .select('ingreso_id')
      .eq('empresa_id', empresaId)
      .eq('tipo_evento', 'entrega')
      .gte('created_at', startISO)
      .lt('created_at', endExclusiveISO)
      .order('created_at', { ascending: true })
      .order('id')
      .range(offset, offset + PAGE_SIZE - 1);

    if (error) {
      console.error('[fetchBitacoraIdsEnRango] Error consultando bitacora en rango:', error.message);
      throw error;
    }

    if (!data || data.length === 0) break;
    data.forEach((r: any) => ids.push(r.ingreso_id));
    if (data.length < PAGE_SIZE) {
      hasMore = false;
    } else {
      offset += PAGE_SIZE;
    }
  }
  return ids;
}

async function fetchFallbackIdsEnRango(
  empresaId: string,
  startISO: string,
  endExclusiveISO: string,
): Promise<string[]> {
  const ids: string[] = [];
  let offset = 0;
  const PAGE_SIZE = 1000;
  let hasMore = true;

  while (hasMore) {
    const { data, error } = await supabase
      .from('taller_ingresos')
      .select('id')
      .eq('empresa_id', empresaId)
      .eq('estado', 'entregado')
      .gte('updated_at', startISO)
      .lt('updated_at', endExclusiveISO)
      .order('id', { ascending: true })
      .range(offset, offset + PAGE_SIZE - 1);

    if (error) {
      console.error('[fetchFallbackIdsEnRango] Error consultando fallback por updated_at:', error.message);
      throw error;
    }

    if (!data || data.length === 0) break;
    data.forEach((r: any) => ids.push(r.id));
    if (data.length < PAGE_SIZE) {
      hasMore = false;
    } else {
      offset += PAGE_SIZE;
    }
  }
  return ids;
}

async function fetchPrimerasEntregasBitacora(
  empresaId: string,
  candidateIds: string[],
  timezone: TallerTimezone,
): Promise<Record<string, string>> {
  if (candidateIds.length === 0) return {};
  const CHUNK_SIZE = 100;
  const bitacoraMap: Record<string, string> = {};

  for (let i = 0; i < candidateIds.length; i += CHUNK_SIZE) {
    const chunk = candidateIds.slice(i, i + CHUNK_SIZE);
    const data = await paginas(
      supabase
        .from('taller_ingresos_bitacora')
        .select('ingreso_id,created_at')
        .eq('empresa_id', empresaId)
        .eq('tipo_evento', 'entrega')
        .in('ingreso_id', chunk)
        .order('created_at')
        .order('id'),
    );
    (data || []).forEach((b: any) => {
      // Al venir ordenado ascendentemente por created_at, la primera aparición
      // de ingreso_id corresponde a la primera entrega histórica real de la orden.
      if (!bitacoraMap[b.ingreso_id]) {
        bitacoraMap[b.ingreso_id] = toBogotaDateStr(b.created_at, timezone);
      }
    });
  }

  return bitacoraMap;
}

export async function getIngresosEntregadosEnRango(
  empresaId: string,
  startStr: string,
  endStr: string,
  selectCols: string,
  timezone: TallerTimezone = 'America/Bogota',
): Promise<{ ingresos: any[]; bitacoraMap: Record<string, string> }> {
  const { startISO, endExclusiveISO } = bogotaDayBounds(startStr, endStr, timezone);

  // 1 y 2. Bitácora de eventos 'entrega' y fallback por updated_at en paralelo
  const [bitacoraIds, fallbackIds] = await Promise.all([
    fetchBitacoraIdsEnRango(empresaId, startISO, endExclusiveISO),
    fetchFallbackIdsEnRango(empresaId, startISO, endExclusiveISO),
  ]);

  const candidateIds = Array.from(new Set([...bitacoraIds, ...fallbackIds]));

  if (candidateIds.length === 0) {
    return { ingresos: [], bitacoraMap: {} };
  }

  // 3 y 4. Buscar primera entrega en bitácora y traer datos de las candidatas en paralelo
  const [bitacoraMap, candidatos] = await Promise.all([
    fetchPrimerasEntregasBitacora(empresaId, candidateIds, timezone),
    fetchIngresosEnChunks(empresaId, candidateIds, selectCols),
  ]);

  // 5. Filtrar estrictamente solo aquellas cuya fecha real de primera entrega caiga dentro de [startStr, endStr]
  const ingresos = candidatos.filter((ing: any) => {
    const diaEfectivo = bitacoraMap[ing.id] ?? toBogotaDateStr(ing.updated_at, timezone);
    return diaEfectivo >= startStr && diaEfectivo <= endStr;
  });

  return { ingresos, bitacoraMap };
}

export async function cargarGastos(
  empresaId: string,
  desde: string,
  hasta: string,
  categoria_id?: unknown,
  ingreso_id?: unknown,
  sin_vincular?: unknown,
  incluirDetalleIngreso = true,
) {
  const { queryStart, queryEnd } = obtenerVentanaConsultaGastos(desde, hasta);

  const selectGastos = incluirDetalleIngreso
    ? `
            id, fecha, descripcion, monto, proveedor, comprobante_url,
            tipo, plantilla_id, periodo_desde, periodo_hasta, notas, created_at, ingreso_id, item_id,
            taller_categorias_gastos(id, nombre, color, icono),
            taller_gastos_recurrentes(id, nombre, frecuencia),
            taller_ingresos(id, estado, fecha_ingreso, taller_vehiculos(placa, marca, linea))
          `
    : `
            id, fecha, descripcion, monto,
            tipo, plantilla_id, periodo_desde, periodo_hasta, ingreso_id, item_id,
            taller_categorias_gastos(id, nombre, color, icono),
            taller_gastos_recurrentes(id, nombre, frecuencia)
          `;

  const fetchGastosVentana = async () => {
    // Paginado explícito para no truncar la ventana de ~13 meses por el límite de filas de Supabase.
    const PAGE_SIZE = 1000;
    const rows: any[] = [];
    let pageOffset = 0;
    while (true) {
      let prorrateoQuery = supabase
        .from('taller_gastos')
        .select(selectGastos)
        .eq('empresa_id', empresaId)
        .or(
          `and(periodo_desde.lte.${hasta},periodo_hasta.gte.${desde}),and(periodo_desde.is.null,fecha.gte.${queryStart},fecha.lte.${queryEnd})`,
        )
        .order('id', { ascending: true })
        .range(pageOffset, pageOffset + PAGE_SIZE - 1);

      if (categoria_id) prorrateoQuery = prorrateoQuery.eq('categoria_id', categoria_id as string);
      if (ingreso_id) prorrateoQuery = prorrateoQuery.eq('ingreso_id', ingreso_id as string);
      if (sin_vincular === 'true') prorrateoQuery = prorrateoQuery.is('ingreso_id', null);

      const { data: pagina, error: errProrrateo } = await prorrateoQuery;
      if (errProrrateo) throw errProrrateo;
      const filas = pagina || [];
      rows.push(...filas);
      if (filas.length < PAGE_SIZE) break;
      pageOffset += PAGE_SIZE;
    }
    return rows;
  };

  let plantillasQuery = supabase
    .from('taller_gastos_recurrentes')
    .select(
      `
          id, created_at, nombre, monto_estimado, frecuencia, dia_del_mes, dia_semana, calendario_pago, calendario_desde, ultimo_registro, ultimo_vencimiento, ultimo_periodo_hasta, ultimo_vencimiento_calendario,
          activa, fecha_inicio, fecha_fin, categoria_id,
          taller_categorias_gastos(id, nombre, color, icono)
        `,
    )
    .eq('empresa_id', empresaId)
    .eq('activa', true);

  if (categoria_id) {
    plantillasQuery = plantillasQuery.eq('categoria_id', categoria_id as string);
  }

  const [gastosVentana, plantillasActivas] = await Promise.all([
    fetchGastosVentana(),
    paginas(plantillasQuery.order('id')),
  ]);
  return { gastosVentana, plantillasActivas };
}
