import { supabase } from '../config/supabase';
import { TallerTimezone, bogotaDayBounds, toBogotaDateStr } from '../utils/dateUtils';
import { obtenerVentanaConsultaGastos } from '../utils/gastosProrrateo';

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

  // 1. Bitácora de eventos 'entrega' en el rango solicitado (paginado para evitar corte de 1000)
  const bitacoraIds = await fetchBitacoraIdsEnRango(empresaId, startISO, endExclusiveISO);

  // 2. Fallback: órdenes entregadas según updated_at en el rango (paginado)
  const fallbackIds = await fetchFallbackIdsEnRango(empresaId, startISO, endExclusiveISO);

  const candidateIds = Array.from(new Set([...bitacoraIds, ...fallbackIds]));

  if (candidateIds.length === 0) {
    return { ingresos: [], bitacoraMap: {} };
  }

  // 3. Buscar en la bitácora la primera entrega de esas órdenes sin filtrar por fecha.
  // Esto previene que una orden entregada en el pasado que se edite hoy (o se re-entregue)
  // tome falsamente la fecha de hoy.
  const bitacoraMap = await fetchPrimerasEntregasBitacora(empresaId, candidateIds, timezone);

  // 4. Traer los datos de las candidatas
  const candidatos = await fetchIngresosEnChunks(empresaId, candidateIds, selectCols);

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
) {
  const { queryStart, queryEnd } = obtenerVentanaConsultaGastos(desde, hasta);

  // Paginado explícito para no truncar la ventana de ~13 meses por el límite de filas de Supabase.
  const PAGE_SIZE = 1000;
  const gastosVentana: any[] = [];
  let pageOffset = 0;
  while (true) {
    let prorrateoQuery = supabase
      .from('taller_gastos')
      .select(
        `
            id, fecha, descripcion, monto, proveedor, comprobante_url,
            tipo, plantilla_id, periodo_desde, periodo_hasta, notas, created_at, ingreso_id, item_id,
            taller_categorias_gastos(id, nombre, color, icono),
            taller_gastos_recurrentes(id, nombre, frecuencia),
            taller_ingresos(id, estado, fecha_ingreso, taller_vehiculos(placa, marca, linea))
          `,
      )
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
    gastosVentana.push(...filas);
    if (filas.length < PAGE_SIZE) break;
    pageOffset += PAGE_SIZE;
  }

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

  const plantillasActivas = await paginas(plantillasQuery.order('id'));
  return { gastosVentana, plantillasActivas };
}
