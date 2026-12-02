import { calendarioValido, coberturaVigente, diaSiguiente, fechaUTC, opcionesVencimiento, proximoVencimiento, vencimiento, vencimientoAnterior } from '../utils/gastosCalendario';
import { calcularPeriodoPago } from '../utils/gastosPeriodos';
import { getTallerTimezone } from './regional.controller';
import { Request, Response } from 'express';
import { supabase } from '../config/supabase';
import { bogotaToday } from '../utils/dateUtils';
import {
  obtenerVentanaConsultaGastos,
  calcularGastosPeriodoConProrrateo,
} from '../utils/gastosProrrateo';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function esFechaValida(fecha: string): boolean {
  if (typeof fecha !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return false;
  const [y, m, d] = fecha.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function esUrlValida(url: string): boolean {
  if (typeof url !== 'string' || url.length > 2048) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || (process.env.NODE_ENV !== 'production' && parsed.protocol === 'http:');
  } catch {
    return false;
  }
}

async function validarCategoria(
  empresaId: string,
  categoriaId: string
): Promise<{ ok: boolean; error?: string }> {
  const { data, error } = await supabase
    .from('taller_categorias_gastos')
    .select('id')
    .eq('id', categoriaId)
    .eq('empresa_id', empresaId)
    .maybeSingle();

  if (error || !data) {
    return { ok: false, error: 'La categoría especificada no existe o no pertenece a tu taller.' };
  }
  return { ok: true };
}

// ─────────────────────────────────────────────────────────────────────────────
// CATEGORÍAS
// ─────────────────────────────────────────────────────────────────────────────

/**
 * GET /api/gastos/categorias
 * Lista las categorías activas de la empresa.
 */
export const getCategorias = async (req: Request, res: Response): Promise<void> => {
  try {
    const { data, error } = await supabase
      .from('taller_categorias_gastos')
      .select('id, nombre, color, icono, es_default, activa')
      .eq('empresa_id', req.empresa_id)
      .eq('activa', true)
      .order('nombre');
    if (error) throw error;
    res.json(data || []);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};

/**
 * POST /api/gastos/categorias
 * Crea una categoría personalizada para la empresa.
 */
export const createCategoria = async (req: Request, res: Response): Promise<void> => {
  try {
    const { nombre, color, icono } = req.body;
    if (!nombre?.trim()) {
      res.status(400).json({ error: 'El nombre de la categoría es obligatorio.' });
      return;
    }
    const { data, error } = await supabase
      .from('taller_categorias_gastos')
      .insert([{ empresa_id: req.empresa_id, nombre: nombre.trim(), color: color || '#6366f1', icono: icono || 'tag' }])
      .select()
      .single();
    if (error) throw error;
    res.status(201).json(data);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};

/**
 * PUT /api/gastos/categorias/:id
 * Actualiza nombre/color/icono de una categoría de la empresa.
 */
export const updateCategoria = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const { nombre, color, icono, activa } = req.body;
    const { data, error } = await supabase
      .from('taller_categorias_gastos')
      .update({ nombre, color, icono, activa })
      .eq('id', id)
      .eq('empresa_id', req.empresa_id)
      .select()
      .single();
    if (error) throw error;
    res.json(data);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};

/**
 * DELETE /api/gastos/categorias/:id
 * Soft-delete: desactiva la categoría (no la borra para preservar histórico).
 */
export const deleteCategoria = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const { error } = await supabase
      .from('taller_categorias_gastos')
      .update({ activa: false })
      .eq('id', id)
      .eq('empresa_id', req.empresa_id)
      .eq('es_default', false); // No se pueden eliminar las categorías base
    if (error) throw error;
    res.json({ ok: true });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};

/**
 * POST /api/gastos/categorias/inicializar
 * Inicializa las categorías por defecto para la empresa actual.
 * Se llama una sola vez al activar el módulo.
 */
export const inicializarCategorias = async (req: Request, res: Response): Promise<void> => {
  try {
    const { error } = await supabase.rpc('inicializar_categorias_gastos', {
      p_empresa_id: req.empresa_id
    });
    if (error) throw error;
    res.json({ ok: true, message: 'Categorías por defecto inicializadas.' });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};

// ─────────────────────────────────────────────────────────────────────────────
// GASTOS EJECUTADOS
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Helper: valida que un vínculo orden-ítem sea válido para el tenant.
 * - ingreso_id debe existir y pertenecer a empresaId.
 * - Si viene item_id, debe existir en items_factura de esa orden y ser tipo === 'repuesto'.
 * - item_id sin ingreso_id se rechaza.
 */
async function validarVinculo(
  empresaId: string,
  ingresoId?: string | null,
  itemId?: string | null
): Promise<{ ok: boolean; error?: string; status?: number }> {
  if (itemId && !ingresoId) {
    return { ok: false, error: 'No se puede vincular un ítem sin especificar la orden de servicio.', status: 400 };
  }

  if (!ingresoId) {
    return { ok: true };
  }

  const { data: orden, error } = await supabase
    .from('taller_ingresos')
    .select('id, items_factura')
    .eq('id', ingresoId)
    .eq('empresa_id', empresaId)
    .single();

  if (error || !orden) {
    return { ok: false, error: 'La orden de servicio especificada no existe o no pertenece a tu taller.', status: 404 };
  }

  if (itemId) {
    const items = Array.isArray(orden.items_factura) ? orden.items_factura : [];
    const itemEncontrado = items.find((i: any) => i && i.id === itemId);
    if (!itemEncontrado) {
      return { ok: false, error: `El ítem con ID '${itemId}' no existe en la orden de servicio.`, status: 400 };
    }
    if (itemEncontrado.tipo !== 'repuesto') {
      return { ok: false, error: 'Solo se pueden vincular gastos a ítems de tipo repuesto.', status: 400 };
    }
  }

  return { ok: true };
}

/**
 * GET /api/gastos
 * Lista gastos con filtros opcionales: desde, hasta, categoria_id, ingreso_id, sin_vincular.
 */
export const getGastos = async (req: Request, res: Response): Promise<void> => {
  try {
    if (req.query.mios === 'true' && (!req.user || req.user.rol === 'tecnico')) { res.sendStatus(403); return; }
    const comprador = req.user?.rol === 'compras' || req.query.mios === 'true' ? req.user?.id : undefined;
    const {
      desde,
      hasta,
      categoria_id,
      ingreso_id,
      sin_vincular,
      prorratear,
      page = '1',
      limit = '50',
    } = req.query;
    const limitNum = Math.max(1, parseInt(limit as string) || 50);
    const offset = (parseInt(page as string) - 1) * limitNum;

    // ── Modo Prorrateado (para Reportes Financieros en vistas cortas/semanales) ──
    if (
      !comprador && prorratear === 'true' &&
      typeof desde === 'string' &&
      typeof hasta === 'string' &&
      esFechaValida(desde) &&
      esFechaValida(hasta)
    ) {
      const { queryStart, queryEnd } = obtenerVentanaConsultaGastos(desde, hasta);

      // Paginado explícito para no truncar la ventana de ~13 meses por el límite de filas de Supabase.
      const PAGE_SIZE = 1000;
      const gastosVentana: any[] = [];
      let pageOffset = 0;
      while (true) {
        let prorrateoQuery = supabase
          .from('taller_gastos')
          .select(`
            id, fecha, descripcion, monto, proveedor, comprobante_url,
            tipo, plantilla_id, periodo_desde, periodo_hasta, notas, created_at, ingreso_id, item_id,
            taller_categorias_gastos(id, nombre, color, icono),
            taller_gastos_recurrentes(id, nombre, frecuencia),
            taller_ingresos(id, estado, fecha_ingreso, taller_vehiculos(placa, marca, linea))
          `)
          .eq('empresa_id', req.empresa_id)
          .or(`and(periodo_desde.lte.${hasta},periodo_hasta.gte.${desde}),and(periodo_desde.is.null,fecha.gte.${queryStart},fecha.lte.${queryEnd})`)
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
        .select(`
          id, nombre, monto_estimado, frecuencia, dia_del_mes, dia_semana, calendario_pago, calendario_desde, ultimo_vencimiento, ultimo_periodo_hasta, ultimo_vencimiento_calendario,
          activa, fecha_inicio, fecha_fin, categoria_id,
          taller_categorias_gastos(id, nombre, color, icono)
        `)
        .eq('empresa_id', req.empresa_id)
        .eq('activa', true);

      if (categoria_id) {
        plantillasQuery = plantillasQuery.eq('categoria_id', categoria_id as string);
      }

      const { data: plantillasActivas, error: errPlantillas } = await plantillasQuery;
      if (errPlantillas) throw errPlantillas;

      const resultado = calcularGastosPeriodoConProrrateo(
        gastosVentana,
        desde,
        hasta,
        plantillasActivas || []
      );
      const paginados = resultado.gastosDetalle.slice(offset, offset + limitNum);

      res.json({
        gastos: paginados,
        total: resultado.gastosDetalle.length,
        totalMonto: resultado.totalGastos,
        totalGastosDirectos: resultado.totalGastosDirectos,
        totalGastosFijos: resultado.totalGastosFijosProrrateados,
        diasPeriodo: resultado.diasPeriodo,
      });
      return;
    }

    // ── Query base (sin paginación) para obtener el total monetario real ──
    // Así el totalMonto siempre refleja el período completo, no solo la página actual.
    let baseQuery = supabase
      .from('taller_gastos')
      .select('monto', { count: 'exact' })
      .eq('empresa_id', req.empresa_id);

    if (typeof req.query.gasto_id === 'string') baseQuery = baseQuery.eq('id', req.query.gasto_id);
    if (comprador) baseQuery = baseQuery.eq('registrado_por', comprador);

    if (desde) baseQuery = baseQuery.gte('fecha', desde as string);
    if (hasta) baseQuery = baseQuery.lte('fecha', hasta as string);
    if (categoria_id) baseQuery = baseQuery.eq('categoria_id', categoria_id as string);
    if (ingreso_id) baseQuery = baseQuery.eq('ingreso_id', ingreso_id as string);
    if (sin_vincular === 'true') baseQuery = baseQuery.is('ingreso_id', null);

    const { data: allMontos, count } = await baseQuery;
    const totalMonto = (allMontos || []).reduce(
      (acc: number, g: any) => acc + Number(g.monto || 0), 0
    );

    // ── Query paginada para la tabla ──────────────────────────────
    let query = supabase
      .from('taller_gastos')
      .select(`
        id, fecha, descripcion, monto, proveedor, comprobante_url,
        tipo, notas, created_at, ingreso_id, item_id, cuenta_id, periodo_desde, periodo_hasta, placa_referencia,
        taller_categorias_gastos(id, nombre, color, icono),
        taller_gastos_recurrentes(id, nombre),
        taller_ingresos(id, estado, fecha_ingreso, taller_vehiculos(placa, marca, linea))
      `)
      .eq('empresa_id', req.empresa_id)
      .order('fecha', { ascending: false })
      .order('created_at', { ascending: false })
      .range(offset, offset + parseInt(limit as string) - 1);

    if (typeof req.query.gasto_id === 'string') query = query.eq('id', req.query.gasto_id);
    if (comprador) query = query.eq('registrado_por', comprador);

    if (desde) query = query.gte('fecha', desde as string);
    if (hasta) query = query.lte('fecha', hasta as string);
    if (categoria_id) query = query.eq('categoria_id', categoria_id as string);
    if (ingreso_id) query = query.eq('ingreso_id', ingreso_id as string);
    if (sin_vincular === 'true') query = query.is('ingreso_id', null);

    const { data, error } = await query;
    if (error) throw error;

    res.json({ gastos: data || [], total: count || 0, totalMonto });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};

type PeriodoPago = Omit<ReturnType<typeof calcularPeriodoPago>, 'periodo'> & {
  periodo: string;
  conCalendario: boolean;
  fechaProgramada?: string;
  pagosDesde?: string;
  pagosHasta?: string;
  anterior?: PeriodoPago | null;
};

type ErrorPago = { error: string; params?: Record<string, unknown> };

function periodoHistorico(frecuencia: string, fecha: string, conCalendario = false): PeriodoPago {
  return { ...calcularPeriodoPago(frecuencia, fecha), periodo: frecuencia, conCalendario };
}

const plantillaInexistente = { error: 'PLANTILLA_GASTO_INEXISTENTE' };

async function obtenerPeriodoPago(
  empresaId: string, plantillaId: string, fechaGasto: string, fechaProgramada?: string, historico?: { desde: string | null; hasta: string | null; vencimiento: string | null }
): Promise<PeriodoPago | ErrorPago> {
  const { data: plantilla, error } = await supabase
    .from('taller_gastos_recurrentes')
    .select('frecuencia, calendario_pago, fecha_inicio, fecha_fin, calendario_desde')
    .eq('empresa_id', empresaId)
    .eq('id', plantillaId)
    .maybeSingle();
  if (error) throw error;
  if (!plantilla) return plantillaInexistente;

  const { frecuencia, calendario_pago: calendario } = plantilla;
  const conCalendario = calendarioValido(frecuencia, calendario);
  if (historico?.desde && historico.hasta) {
    return {
      desde: historico.desde, hasta: historico.hasta, periodo: 'cubierto', conCalendario,
      fechaProgramada: historico.vencimiento ?? undefined,
      pagosDesde: historico.vencimiento ?? undefined, pagosHasta: historico.vencimiento ?? undefined,
    };
  }
  if (historico) return periodoHistorico(frecuencia, fechaGasto, conCalendario);
  if (!conCalendario) {
    return fechaProgramada ? { error: 'VENCIMIENTO_GASTO_INVALIDO' } : periodoHistorico(frecuencia, fechaGasto);
  }
  const vigencia = { inicio: plantilla.fecha_inicio, fin: plantilla.fecha_fin, desde: plantilla.calendario_desde };
  if (!fechaProgramada) {
    return { error: 'VENCIMIENTO_REQUERIDO', params: opcionesVencimiento(frecuencia, calendario, fechaGasto, vigencia) };
  }
  const periodo = coberturaVigente(frecuencia, calendario, fechaProgramada, vigencia);
  if (!periodo) return { error: 'VENCIMIENTO_GASTO_INVALIDO' };
  const anterior = frecuencia === 'quincenal' && !calendario.anterior
    ? vencimientoAnterior(frecuencia, calendario, fechaProgramada, vigencia) : null;
  return { ...periodo, conCalendario, anterior: anterior && { ...anterior, conCalendario } };
}

type PagoExistente = { fecha: string; monto: number | string; periodo_desde?: string | null; periodo_hasta?: string | null };
type CodigoConflicto = 'GASTO_PERIODO_SOLAPADO' | 'GASTO_PERIODO_DUPLICADO' | 'GASTO_ABONO_NOTA_REQUERIDA';

function conflictoPago(error: CodigoConflicto, periodo: PeriodoPago, existente?: PagoExistente): ErrorPago {
  return { error, params: {
    periodo: periodo.periodo, desde: periodo.desde, hasta: periodo.hasta, con_calendario: periodo.conCalendario,
    pago: existente ? { fecha: existente.fecha, monto: Number(existente.monto) } : null,
  } };
}

function encontrarSolapado(pagos: PagoExistente[], periodo: PeriodoPago) {
  return periodo.fechaProgramada ? pagos.find(pago => pago.periodo_desde && pago.periodo_hasta &&
    (pago.periodo_desde !== periodo.desde || pago.periodo_hasta !== periodo.hasta)) : undefined;
}

function errorDuplicado(pagos: PagoExistente[], periodo: PeriodoPago, monto: number, notas: unknown): ErrorPago | null {
  const solapado = encontrarSolapado(pagos, periodo);
  if (solapado) return conflictoPago('GASTO_PERIODO_SOLAPADO', periodo, solapado);
  const duplicado = pagos.find(pago => Number(pago.monto) === monto);
  if (duplicado) return conflictoPago('GASTO_PERIODO_DUPLICADO', periodo, duplicado);
  if (pagos.length && !(typeof notas === 'string' && notas.trim())) {
    return conflictoPago('GASTO_ABONO_NOTA_REQUERIDA', periodo, pagos[0]);
  }
  return null;
}

async function buscarPagosPeriodo(empresaId: string, plantillaId: string, pago: PeriodoPago, excluirId?: unknown) {
  let query = supabase.from('taller_gastos')
    .select('fecha, monto, periodo_desde, periodo_hasta')
    .eq('empresa_id', empresaId)
    .eq('plantilla_id', plantillaId)
    .or(filtroPeriodo(pago.desde, pago.hasta, pago.pagosDesde, pago.pagosHasta));
  if (excluirId) query = query.neq('id', excluirId);
  const { data, error } = await query.order('fecha', { ascending: false }).order('id');
  if (error) throw error;
  return data ?? [];
}

async function consultarConflicto(
  codigo: 'GASTO_PERIODO_SOLAPADO' | 'GASTO_PERIODO_DUPLICADO', empresaId: string, plantillaId: string,
  periodos: PeriodoPago[], monto: number, excluirId?: unknown
) {
  for (const periodo of periodos) {
    const pagos = await buscarPagosPeriodo(empresaId, plantillaId, periodo, excluirId);
    const existente = codigo === 'GASTO_PERIODO_SOLAPADO'
      ? encontrarSolapado(pagos, periodo)
      : pagos.find(p => Number(p.monto) === monto && p.periodo_desde === periodo.desde && p.periodo_hasta === periodo.hasta);
    if (existente) return conflictoPago(codigo, periodo, existente);
  }
  // El pago que causó la colisión pudo borrarse antes de esta consulta.
  return conflictoPago(codigo, periodos[0]);
}

function codigoConflictoDb(error: { code: string; message?: string } | null) {
  if (error?.code === 'P0001' && error.message === 'GASTO_PERIODO_SOLAPADO') return 'GASTO_PERIODO_SOLAPADO';
  if (error?.code === '23505' && error.message?.includes('taller_gastos_periodo_monto_unique')) return 'GASTO_PERIODO_DUPLICADO';
  return null;
}

function datosCobertura(pago: PeriodoPago) {
  return pago.fechaProgramada ? {
    vencimiento_programado: pago.fechaProgramada, periodo_desde: pago.desde, periodo_hasta: pago.hasta,
  } : {};
}

/**
 * POST /api/gastos
 * Registra un nuevo gasto ejecutado (opcionalmente vinculado a orden e ítem).
 */
export const findPurchaseOrders = async (req: Request, res: Response): Promise<void> => {
  const plate = typeof req.query.placa === 'string' ? req.query.placa.trim().toUpperCase() : '';
  if (!plate || plate.length > 70) { res.sendStatus(400); return; }
  try {
    const { data: vehicle, error: vehicleError } = await supabase.from('taller_vehiculos').select('id')
      .eq('empresa_id', req.empresa_id).eq('placa', plate).maybeSingle();
    if (vehicleError) throw vehicleError;
    if (!vehicle) { res.json([]); return; }
    const { data, error } = await supabase.from('taller_ingresos').select('id, fecha_ingreso, estado')
      .eq('empresa_id', req.empresa_id).eq('vehiculo_id', vehicle.id).order('fecha_ingreso', { ascending: false }).limit(10);
    if (error) throw error;
    res.json(data ?? []);
  } catch { res.sendStatus(503); }
};

const expenseSelect = `
  id, fecha, descripcion, monto, proveedor, comprobante_url, tipo, notas, ingreso_id, item_id, placa_referencia,
  taller_categorias_gastos(id, nombre, color, icono),
  taller_ingresos(id, estado, fecha_ingreso, taller_vehiculos(placa, marca, linea))
`;

async function existingExpense(req: Request, key: string) {
  let query = supabase.from('taller_gastos').select(expenseSelect)
    .eq('empresa_id', req.empresa_id).eq('idempotency_key', key);
  query = req.user?.id ? query.eq('registrado_por', req.user.id) : query.is('registrado_por', null);
  const { data, error } = await query.maybeSingle();
  if (error) throw error;
  return data;
}

export const createGasto = async (req: Request, res: Response): Promise<void> => {
  try {
    const {
      fecha,
      categoria_id,
      descripcion,
      monto,
      proveedor,
      comprobante_url,
      tipo,
      plantilla_id,
      notas,
      ingreso_id,
      item_id,
      idempotency_key,
      placa_referencia,
    } = req.body;

    if (idempotency_key !== undefined && (typeof idempotency_key !== 'string' ||
        !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(idempotency_key))) {
      res.sendStatus(400);
      return;
    }
    if (req.user?.rol === 'compras' && (!idempotency_key || plantilla_id || (tipo && tipo !== 'unico'))) {
      res.sendStatus(400);
      return;
    }
    if (placa_referencia !== undefined && (typeof placa_referencia !== 'string' || placa_referencia.length > 70)) {
      res.sendStatus(400);
      return;
    }
    if (idempotency_key) {
      const existing = await existingExpense(req, idempotency_key);
      if (existing) { res.status(200).json(existing); return; }
    }

    if (!descripcion || typeof descripcion !== 'string' || !descripcion.trim()) {
      res.status(400).json({ error: 'La descripción es obligatoria y debe ser texto.' });
      return;
    }
    const montoNum = Number(monto);
    if (!Number.isFinite(montoNum) || montoNum <= 0 || montoNum > 999_999_999) {
      res.status(400).json({ error: 'El monto debe ser un número válido mayor a cero y menor a 1.000 millones.' });
      return;
    }
    if (fecha && !esFechaValida(fecha)) {
      res.status(400).json({ error: 'La fecha no es válida (use formato YYYY-MM-DD).' });
      return;
    }

    if (comprobante_url && !esUrlValida(comprobante_url)) {
      res.status(400).json({ error: 'El comprobante debe ser una URL válida con protocolo https.' });
      return;
    }

    if (categoria_id) {
      const validacionCat = await validarCategoria(req.empresa_id!, categoria_id);
      if (!validacionCat.ok) {
        res.status(400).json({ error: validacionCat.error });
        return;
      }
    }

    if (ingreso_id || item_id) {
      const validacion = await validarVinculo(req.empresa_id!, ingreso_id, item_id);
      if (!validacion.ok) {
        res.status(validacion.status || 400).json({ error: validacion.error });
        return;
      }
    }

    const fechaProgramada = req.body.vencimiento_programado;
    if (fechaProgramada !== undefined && (!plantilla_id || !esFechaValida(fechaProgramada))) {
      res.status(400).json({ error: 'VENCIMIENTO_GASTO_INVALIDO' });
      return;
    }
    const opcionAnterior = req.body.opcion_periodo_anterior;
    if (opcionAnterior !== undefined && opcionAnterior !== 'anterior' && opcionAnterior !== 'ambos' && opcionAnterior !== 'actual') {
      res.status(400).json({ error: 'VENCIMIENTO_GASTO_INVALIDO' });
      return;
    }
    const fechaEfectiva = fecha || bogotaToday(undefined, await getTallerTimezone(req.empresa_id!));
    let periodoPago: PeriodoPago | undefined;
    let segundoPago: PeriodoPago | undefined;
    if (plantilla_id) {
      const resultado = await obtenerPeriodoPago(req.empresa_id!, plantilla_id, fechaEfectiva, fechaProgramada);
      if ('error' in resultado) {
        res.status(400).json(resultado);
        return;
      }
      periodoPago = resultado;
      const anterior = periodoPago.anterior;
      const pagosAnteriores = anterior && await buscarPagosPeriodo(req.empresa_id!, plantilla_id, anterior);
      const anteriorPendiente = anterior && pagosAnteriores && pagosAnteriores.length === 0 ? anterior : null;
      if (anteriorPendiente && !opcionAnterior) {
        res.status(409).json({ error: 'PERIODO_ANTERIOR_PENDIENTE', params: {
          anterior: { fecha: anteriorPendiente.fechaProgramada, desde: anteriorPendiente.desde, hasta: anteriorPendiente.hasta },
          actual: { fecha: periodoPago.fechaProgramada, desde: periodoPago.desde, hasta: periodoPago.hasta },
        } });
        return;
      }
      if (opcionAnterior && (!anteriorPendiente || req.body.vencimiento_anterior_confirmado !== anteriorPendiente.fechaProgramada)) {
        res.status(409).json({ error: 'PERIODO_ANTERIOR_CAMBIO' });
        return;
      }
      if (opcionAnterior === 'anterior' && anteriorPendiente) periodoPago = anteriorPendiente;
      if (opcionAnterior === 'ambos' && anteriorPendiente) segundoPago = anteriorPendiente;

      const pagosExistentes = await buscarPagosPeriodo(req.empresa_id!, plantilla_id, periodoPago);
      const rechazo = errorDuplicado(pagosExistentes, periodoPago, montoNum, notas);
      if (rechazo) {
        res.status(400).json(rechazo);
        return;
      }
    } else if (opcionAnterior) {
      res.status(400).json({ error: 'VENCIMIENTO_GASTO_INVALIDO' });
      return;
    }

    const fila = {
      empresa_id: req.empresa_id,
      fecha: fechaEfectiva,
      cuenta_id: req.body.cuenta_id || null,
      caja_creado_por: req.user_email,
      categoria_id: categoria_id || null,
      descripcion: descripcion.trim(),
      monto: montoNum,
      proveedor: typeof proveedor === 'string' ? proveedor.trim() || null : null,
      comprobante_url: comprobante_url || null,
      tipo: tipo || 'unico',
      plantilla_id: plantilla_id || null,
      ...(periodoPago && datosCobertura(periodoPago)),
      notas: typeof notas === 'string' ? notas.trim() || null : null,
      ingreso_id: ingreso_id || null,
      item_id: ingreso_id ? (item_id || null) : null,
      registrado_por: req.user?.id ?? null,
      idempotency_key: idempotency_key ?? null,
      placa_referencia: typeof placa_referencia === 'string' ? placa_referencia.trim().toUpperCase() || null : null,
    };
    const filas = segundoPago ? [fila, { ...fila, ...datosCobertura(segundoPago), idempotency_key: null }] : [fila];
    const insercion = supabase.from('taller_gastos').insert(filas).select(expenseSelect);
    const { data, error } = segundoPago ? await insercion : await insercion.single();
    if (error?.code === 'P0001' && error.message === 'VENCIMIENTO_GASTO_INVALIDO') {
      res.status(400).json({ error: error.message });
      return;
    }
    const conflictoDb = codigoConflictoDb(error);
    if (conflictoDb && plantilla_id && periodoPago) {
      const periodos = segundoPago ? [periodoPago, segundoPago] : [periodoPago];
      res.status(400).json(await consultarConflicto(conflictoDb, req.empresa_id!, plantilla_id, periodos, montoNum));
      return;
    }
    if (error?.code === '23505' && idempotency_key) {
      const existing = await existingExpense(req, idempotency_key);
      if (existing) res.status(200).json(existing);
      else res.sendStatus(409);
      return;
    }
    if (error) throw error;

    // Si viene de una plantilla recurrente, actualizar su último_registro solo si la fecha es mayor
    if (!periodoPago?.fechaProgramada && plantilla_id && fecha) {
      const { data: recData } = await supabase
        .from('taller_gastos_recurrentes')
        .select('ultimo_registro')
        .eq('id', plantilla_id)
        .eq('empresa_id', req.empresa_id)
        .maybeSingle();

      if (!recData?.ultimo_registro || fecha > recData.ultimo_registro) {
        await supabase
          .from('taller_gastos_recurrentes')
          .update({ ultimo_registro: fecha })
          .eq('id', plantilla_id)
          .eq('empresa_id', req.empresa_id);
      }
    }

    res.status(201).json(data);
  } catch (error: any) {
    const cajaError = error.message?.startsWith('caja_') ? error.message :
      error.message?.startsWith('Caja:') || error.code === '23503' && error.message?.includes('cuenta') ? 'caja_datos_invalidos' : null;
    if (cajaError) { res.status(400).json({ error: cajaError }); return; }
    res.status(500).json({ error: error.message });
  }
};

// ─────────────────────────────────────────────────────────────────────────────
// BATCH
// ─────────────────────────────────────────────────────────────────────────────

/**
 * POST /api/gastos/batch
 * Registra N gastos en un único lote atómico (para facturas con varios repuestos).
 *
 * Orden de evaluación:
 *   1. Idempotencia — si lote_id ya existe devuelve los gastos ya creados (200).
 *   2. Validaciones de negocio (con número de fila).
 *   3. Detección de duplicados en servidor → 409 (si confirmar_duplicados no es true).
 *   4. Inserción con lote_orden para garantizar atomicidad ante reintentos concurrentes.
 */
export const createGastosBatch = async (req: Request, res: Response): Promise<void> => {
  try {
    const empresaId = req.empresa_id!;
    const {
      lote_id,
      filas,
      confirmar_duplicados = false,
    }: {
      lote_id: string;
      filas: {
        fecha?: string;
        categoria_id?: string;
        descripcion: string;
        monto: number;
        proveedor?: string;
        notas?: string;
        comprobante_url?: string;
        ingreso_id?: string;
        item_id?: string;
      }[];
      confirmar_duplicados?: boolean;
    } = req.body;

    // ── Validaciones básicas del wrapper ──────────────────────────────────
    if (!lote_id || typeof lote_id !== 'string' || !UUID_REGEX.test(lote_id)) {
      res.status(400).json({ error: 'lote_id debe ser un UUID válido.' });
      return;
    }
    if (!Array.isArray(filas) || filas.length === 0) {
      res.status(400).json({ error: 'Se requiere al menos una fila.' });
      return;
    }
    if (filas.length > 50) {
      res.status(400).json({ error: 'Máximo 50 filas por lote.' });
      return;
    }

    // Validar de inmediato que cada elemento sea un objeto válido
    for (let i = 0; i < filas.length; i++) {
      const f = filas[i];
      const num = i + 1;
      if (!f || typeof f !== 'object' || Array.isArray(f)) {
        res.status(400).json({ error: `Fila ${num}: La fila debe ser un objeto válido.`, fila: num });
        return;
      }
    }

    // ── 1. IDEMPOTENCIA ───────────────────────────────────────────────────
    const { data: existentes, error: errorExistentes } = await supabase
      .from('taller_gastos')
      .select(`
        id, fecha, descripcion, monto, proveedor, comprobante_url, tipo, notas,
        ingreso_id, item_id, lote_id, lote_orden,
        taller_categorias_gastos(id, nombre, color, icono),
        taller_ingresos(id, estado, fecha_ingreso, taller_vehiculos(placa, marca, linea))
      `)
      .eq('empresa_id', empresaId)
      .eq('lote_id', lote_id)
      .order('lote_orden', { ascending: true });

    if (errorExistentes) throw errorExistentes;

    if (existentes && existentes.length > 0) {
      // Lote ya procesado: respuesta idempotente
      res.status(200).json({ gastos: existentes, idempotente: true });
      return;
    }

    // ── 2. VALIDACIONES DE NEGOCIO POR FILA ──────────────────────────────
    const today = bogotaToday(undefined, await getTallerTimezone(req.empresa_id!));

    // a) Recopilar categoria_ids únicos para validar en una sola consulta
    const categoriaIdsUsados = [...new Set(
      filas.map(f => f.categoria_id).filter((id): id is string => !!id)
    )];
    let categoriaIdsValidos = new Set<string>();
    if (categoriaIdsUsados.length > 0) {
      const { data: catRows, error: errorCat } = await supabase
        .from('taller_categorias_gastos')
        .select('id')
        .eq('empresa_id', empresaId)
        .in('id', categoriaIdsUsados);
      if (errorCat) throw errorCat;
      categoriaIdsValidos = new Set((catRows || []).map((c: any) => c.id));
    }

    // b) Recopilar ingreso_ids únicos para validar en una sola consulta
    const ingresoIdsUsados = [...new Set(
      filas.map(f => f.ingreso_id).filter((id): id is string => !!id)
    )];
    const ordenesMap = new Map<string, any>();
    if (ingresoIdsUsados.length > 0) {
      const { data: ordenRows, error: errorOrden } = await supabase
        .from('taller_ingresos')
        .select('id, items_factura')
        .eq('empresa_id', empresaId)
        .in('id', ingresoIdsUsados);
      if (errorOrden) throw errorOrden;
      for (const o of (ordenRows || [])) {
        ordenesMap.set(o.id, o);
      }
    }

    for (let i = 0; i < filas.length; i++) {
      const fila = filas[i];
      const num = i + 1;

      if (!fila.descripcion || typeof fila.descripcion !== 'string' || !fila.descripcion.trim()) {
        res.status(400).json({ error: `Fila ${num}: La descripción es obligatoria y debe ser texto.`, fila: num });
        return;
      }
      const montoNum = Number(fila.monto);
      if (!Number.isFinite(montoNum) || montoNum <= 0 || montoNum > 999_999_999) {
        res.status(400).json({ error: `Fila ${num}: El monto debe ser un número válido mayor a 0 y menor a 1.000 millones.`, fila: num });
        return;
      }
      if (fila.fecha && !esFechaValida(fila.fecha)) {
        res.status(400).json({ error: `Fila ${num}: Fecha inválida (use formato YYYY-MM-DD existente en el calendario).`, fila: num });
        return;
      }
      if (fila.proveedor !== undefined && fila.proveedor !== null && typeof fila.proveedor !== 'string') {
        res.status(400).json({ error: `Fila ${num}: El proveedor debe ser texto.`, fila: num });
        return;
      }
      if (fila.notas !== undefined && fila.notas !== null && typeof fila.notas !== 'string') {
        res.status(400).json({ error: `Fila ${num}: Las notas deben ser texto.`, fila: num });
        return;
      }
      if (fila.comprobante_url && !esUrlValida(fila.comprobante_url)) {
        res.status(400).json({ error: `Fila ${num}: El comprobante debe ser una URL válida con protocolo https.`, fila: num });
        return;
      }
      if (fila.categoria_id && !categoriaIdsValidos.has(fila.categoria_id)) {
        res.status(400).json({ error: `Fila ${num}: La categoría especificada no pertenece a tu taller.`, fila: num });
        return;
      }
      if (fila.item_id && !fila.ingreso_id) {
        res.status(400).json({ error: `Fila ${num}: No se puede vincular un ítem sin especificar la orden.`, fila: num });
        return;
      }
      if (fila.ingreso_id) {
        const orden = ordenesMap.get(fila.ingreso_id);
        if (!orden) {
          res.status(400).json({ error: `Fila ${num}: La orden de servicio no existe o no pertenece a tu taller.`, fila: num });
          return;
        }
        if (fila.item_id) {
          const items = Array.isArray(orden.items_factura) ? orden.items_factura : [];
          const item = items.find((it: any) => it?.id === fila.item_id);
          if (!item) {
            res.status(400).json({ error: `Fila ${num}: El ítem no existe en la orden de servicio.`, fila: num });
            return;
          }
          if (item.tipo !== 'repuesto') {
            res.status(400).json({ error: `Fila ${num}: Solo se pueden vincular gastos a ítems de tipo repuesto.`, fila: num });
            return;
          }
        }
      }
    }

    // ── 3. DETECCIÓN DE DUPLICADOS EN SERVIDOR ────────────────────────────
    if (!confirmar_duplicados) {
      const filasConProveedor = filas.filter(f => f.proveedor && typeof f.proveedor === 'string' && f.proveedor.trim());
      if (filasConProveedor.length > 0) {
        const montosUnicos = [...new Set(filasConProveedor.map(f => Number(f.monto)))];
        // Rango de fechas ±7 días respecto al mínimo/máximo de fechas del lote
        const fechasLote = filas.map(f => f.fecha || today);
        const fechaMin = new Date(Math.min(...fechasLote.map(d => new Date(d).getTime())));
        const fechaMax = new Date(Math.max(...fechasLote.map(d => new Date(d).getTime())));
        fechaMin.setDate(fechaMin.getDate() - 7);
        fechaMax.setDate(fechaMax.getDate() + 7);
        const dMin = fechaMin.toISOString().split('T')[0];
        const dMax = fechaMax.toISOString().split('T')[0];

        const { data: candidatos, error: errorCandidatos } = await supabase
          .from('taller_gastos')
          .select('id, fecha, descripcion, monto, proveedor')
          .eq('empresa_id', empresaId)
          .gte('fecha', dMin)
          .lte('fecha', dMax)
          .in('monto', montosUnicos);

        if (errorCandidatos) throw errorCandidatos;

        if (candidatos && candidatos.length > 0) {
          const duplicados: any[] = [];
          for (const fila of filasConProveedor) {
            const provNorm = fila.proveedor!.toLowerCase().trim();
            const fechaFila = new Date(fila.fecha || today);
            for (const c of candidatos) {
              if (!c.proveedor) continue;
              if (c.proveedor.toLowerCase().trim() !== provNorm) continue;
              if (Number(c.monto) !== Number(fila.monto)) continue;
              const diffDias = Math.abs(new Date(c.fecha).getTime() - fechaFila.getTime()) / 86400000;
              if (diffDias <= 7) {
                duplicados.push({ fila_nueva: fila, existente: c });
              }
            }
          }
          if (duplicados.length > 0) {
            res.status(409).json({
              error: 'Se detectaron posibles gastos duplicados. Revísalos y confirma para guardar.',
              duplicados,
            });
            return;
          }
        }
      }
    }

    // ── 4. INSERCIÓN ATÓMICA CON lote_orden ───────────────────────────────
    const rows = filas.map((fila, i) => ({
      empresa_id: empresaId,
      lote_id,
      lote_orden: i + 1,
      cuenta_id: (fila as typeof fila & { cuenta_id?: string }).cuenta_id || null,
      caja_creado_por: req.user_email,
      fecha: fila.fecha || today,
      categoria_id: fila.categoria_id || null,
      descripcion: fila.descripcion.trim(),
      monto: Number(fila.monto),
      proveedor: typeof fila.proveedor === 'string' ? fila.proveedor.trim() || null : null,
      notas: typeof fila.notas === 'string' ? fila.notas.trim() || null : null,
      comprobante_url: fila.comprobante_url || null,
      tipo: 'unico' as const,
      ingreso_id: fila.ingreso_id || null,
      item_id: fila.ingreso_id ? (fila.item_id || null) : null,
    }));

    const { data, error: insertError } = await supabase
      .from('taller_gastos')
      .insert(rows)
      .select(`
        id, fecha, descripcion, monto, proveedor, comprobante_url, tipo, notas,
        ingreso_id, item_id, lote_id, lote_orden,
        taller_categorias_gastos(id, nombre, color, icono),
        taller_ingresos(id, estado, fecha_ingreso, taller_vehiculos(placa, marca, linea))
      `);

    if (insertError) {
      // Código 23505 = violación de índice único → colisión concurrente de lote_id+lote_orden
      if (insertError.code === '23505') {
        const { data: existentesRetry, error: errorRetry } = await supabase
          .from('taller_gastos')
          .select(`
            id, fecha, descripcion, monto, proveedor, comprobante_url, tipo, notas,
            ingreso_id, item_id, lote_id, lote_orden,
            taller_categorias_gastos(id, nombre, color, icono),
            taller_ingresos(id, estado, fecha_ingreso, taller_vehiculos(placa, marca, linea))
          `)
          .eq('empresa_id', empresaId)
          .eq('lote_id', lote_id)
          .order('lote_orden', { ascending: true });
        if (errorRetry) throw errorRetry;
        res.status(200).json({ gastos: existentesRetry || [], idempotente: true });
        return;
      }
      throw insertError;
    }

    res.status(201).json({ gastos: data || [] });
  } catch (error: any) {
    const cajaError = error.message?.startsWith('caja_') ? error.message :
      error.message?.startsWith('Caja:') || error.code === '23503' && error.message?.includes('cuenta') ? 'caja_datos_invalidos' : null;
    if (cajaError) { res.status(400).json({ error: cajaError }); return; }
    res.status(500).json({ error: error.message });
  }
};

/**
 * PATCH /api/gastos/batch-vinculo
 * Actualiza el vínculo orden/ítem de múltiples gastos mediante una RPC SQL atómica.
 * El RPC valida que cada orden e ítem pertenezca a la empresa (fail-closed multi-tenant).
 */
export const patchVinculoGastoBatch = async (req: Request, res: Response): Promise<void> => {
  try {
    const empresaId = req.empresa_id!;
    const { vinculos } = req.body as {
      vinculos: { gasto_id: string; ingreso_id?: string; item_id?: string }[];
    };

    if (!Array.isArray(vinculos) || vinculos.length === 0) {
      res.status(400).json({ error: 'Se requiere al menos un vínculo.' });
      return;
    }
    if (vinculos.length > 50) {
      res.status(400).json({ error: 'Máximo 50 vínculos por operación.' });
      return;
    }

    for (const v of vinculos) {
      if (!v.gasto_id || typeof v.gasto_id !== 'string' || !UUID_REGEX.test(v.gasto_id)) {
        res.status(400).json({ error: `gasto_id inválido: '${v.gasto_id}'. Debe ser un UUID válido.` });
        return;
      }
      if (v.ingreso_id && (typeof v.ingreso_id !== 'string' || !UUID_REGEX.test(v.ingreso_id))) {
        res.status(400).json({ error: `ingreso_id inválido: '${v.ingreso_id}'. Debe ser un UUID válido.` });
        return;
      }
    }

    const { data, error } = await supabase.rpc('actualizar_vinculos_gastos', {
      p_empresa_id: empresaId,
      p_vinculos: vinculos,
    });

    if (error) {
      // P0001 = RAISE EXCEPTION en PostgreSQL (regla de validación de negocio)
      if (error.code === 'P0001') {
        res.status(400).json({ error: error.message });
        return;
      }
      res.status(500).json({ error: error.message });
      return;
    }

    res.json(data);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};

/**
 * PUT /api/gastos/:id
 * Actualiza un gasto existente.
 */
export const updateGasto = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;

    // Verificar si el gasto corresponde a una liquidación de comisiones de técnicos
    const { data: gastoActual, error: findError } = await supabase
      .from('taller_gastos')
      .select('id, descripcion, monto, fecha, notas, plantilla_id, vencimiento_programado, periodo_desde, periodo_hasta, cuenta_id')
      .eq('id', id)
      .eq('empresa_id', req.empresa_id)
      .maybeSingle();

    if (findError || !gastoActual) {
      res.status(404).json({ error: 'El gasto no existe o no pertenece a tu taller.' });
      return;
    }

    const { data: comisionVinculada, error: comisionError } = await supabase
      .from('taller_ingresos_tecnicos')
      .select('id')
      .eq('gasto_id', id)
      .limit(1)
      .maybeSingle();

    if (comisionError) {
      res.status(500).json({ error: 'Error al verificar restricciones del gasto.' });
      return;
    }

    if (comisionVinculada) {
      res.status(400).json({
        error: 'Este gasto corresponde a una liquidación de técnicos y no puede modificarse manualmente.',
      });
      return;
    }

    const {
      fecha,
      categoria_id,
      descripcion,
      monto,
      proveedor,
      comprobante_url,
      notas,
      ingreso_id,
      item_id
    } = req.body;

    const payload: Record<string, any> = {
      updated_at: new Date().toISOString()
    };

    payload.cuenta_id = req.body.cuenta_id === undefined ? gastoActual.cuenta_id : req.body.cuenta_id || null;
    payload.caja_creado_por = req.user_email;
    if (fecha !== undefined) {
      if (!esFechaValida(fecha)) {
        res.status(400).json({ error: 'La fecha no es válida (use formato YYYY-MM-DD).' });
        return;
      }
      payload.fecha = fecha;
    }

    if (categoria_id !== undefined) {
      if (categoria_id !== null) {
        const validacionCat = await validarCategoria(req.empresa_id!, categoria_id);
        if (!validacionCat.ok) {
          res.status(400).json({ error: validacionCat.error });
          return;
        }
      }
      payload.categoria_id = categoria_id;
    }

    if (descripcion !== undefined) {
      if (typeof descripcion !== 'string' || !descripcion.trim()) {
        res.status(400).json({ error: 'La descripción es obligatoria y debe ser texto.' });
        return;
      }
      payload.descripcion = descripcion.trim();
    }

    if (monto !== undefined) {
      const montoNum = Number(monto);
      if (!Number.isFinite(montoNum) || montoNum <= 0 || montoNum > 999_999_999) {
        res.status(400).json({ error: 'El monto debe ser un número válido mayor a 0 y menor a 1.000 millones.' });
        return;
      }
      payload.monto = montoNum;
    }

    if (proveedor !== undefined) {
      payload.proveedor = typeof proveedor === 'string' ? proveedor.trim() || null : null;
    }
    if (comprobante_url !== undefined) {
      if (comprobante_url !== null && !esUrlValida(comprobante_url)) {
        res.status(400).json({ error: 'El comprobante debe ser una URL válida con protocolo https.' });
        return;
      }
      payload.comprobante_url = comprobante_url;
    }
    if (notas !== undefined) {
      payload.notas = typeof notas === 'string' ? notas.trim() || null : null;
    }

    // Manejo de vínculo: undefined conserva el vínculo actual, null desvincula
    if (ingreso_id !== undefined || item_id !== undefined) {
      if (ingreso_id === null) {
        payload.ingreso_id = null;
        payload.item_id = null;
      } else if (ingreso_id) {
        const validacion = await validarVinculo(req.empresa_id!, ingreso_id, item_id);
        if (!validacion.ok) {
          res.status(validacion.status || 400).json({ error: validacion.error });
          return;
        }
        payload.ingreso_id = ingreso_id;
        payload.item_id = item_id || null;
      } else if (item_id !== undefined) {
        // Consultar el gasto actual para verificar su ingreso_id existente
        const { data: currentGasto } = await supabase
          .from('taller_gastos')
          .select('ingreso_id')
          .eq('id', id)
          .eq('empresa_id', req.empresa_id)
          .single();

        const currentIngresoId = currentGasto?.ingreso_id;
        if (item_id && !currentIngresoId) {
          res.status(400).json({ error: 'No se puede vincular un ítem a un gasto sin orden vinculada.' });
          return;
        }
        if (item_id && currentIngresoId) {
          const validacion = await validarVinculo(req.empresa_id!, currentIngresoId, item_id);
          if (!validacion.ok) {
            res.status(validacion.status || 400).json({ error: validacion.error });
            return;
          }
        }
        payload.item_id = item_id || null;
      }
    }

    const effectivePlantillaId = gastoActual.plantilla_id;
    const effectiveFecha = payload.fecha || gastoActual.fecha;
    const effectiveMonto = payload.monto !== undefined ? payload.monto : Number(gastoActual.monto);
    const effectiveNotas = payload.notas !== undefined ? payload.notas : gastoActual.notas;

    let periodoPago: PeriodoPago | undefined;
    if (effectivePlantillaId && effectiveFecha) {
      const resultado = await obtenerPeriodoPago(req.empresa_id!, effectivePlantillaId, effectiveFecha, undefined, {
        desde: gastoActual.periodo_desde, hasta: gastoActual.periodo_hasta, vencimiento: gastoActual.vencimiento_programado,
      });
      if ('error' in resultado) {
        res.status(400).json(resultado);
        return;
      }
      periodoPago = resultado;
      const otrosPagos = await buscarPagosPeriodo(req.empresa_id!, effectivePlantillaId, periodoPago, id);
      const rechazo = errorDuplicado(otrosPagos, periodoPago, effectiveMonto, effectiveNotas);
      if (rechazo) {
        res.status(400).json(rechazo);
        return;
      }
    }

    const { data, error } = await supabase
      .from('taller_gastos')
      .update(payload)
      .eq('id', id)
      .eq('empresa_id', req.empresa_id)
      .select(`
        id, fecha, descripcion, monto, proveedor, comprobante_url, tipo, notas,
        ingreso_id, item_id,
        taller_categorias_gastos(id, nombre, color, icono),
        taller_ingresos(id, estado, fecha_ingreso, taller_vehiculos(placa, marca, linea))
      `)
      .single();
    const conflictoDb = codigoConflictoDb(error);
    if (conflictoDb && effectivePlantillaId && periodoPago) {
      res.status(400).json(await consultarConflicto(conflictoDb, req.empresa_id!, effectivePlantillaId, [periodoPago], effectiveMonto, id));
      return;
    }
    if (error) throw error;
    res.json(data);
  } catch (error: any) {
    const cajaError = error.message?.startsWith('caja_') ? error.message :
      error.message?.startsWith('Caja:') || error.code === '23503' && error.message?.includes('cuenta') ? 'caja_datos_invalidos' : null;
    if (cajaError) { res.status(400).json({ error: cajaError }); return; }
    res.status(500).json({ error: error.message });
  }
};

/**
 * PATCH /api/gastos/:id/vinculo
 * Actualiza únicamente el vínculo de un gasto con una orden e ítem.
 * Usado desde Checkout para vincular gastos existentes sin reenviar monto, fecha, etc.
 */
export const patchVinculoGasto = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const { ingreso_id, item_id } = req.body;

    // Verificar que el gasto exista y pertenezca a la empresa
    const { data: existingGasto, error: findError } = await supabase
      .from('taller_gastos')
      .select('id')
      .eq('id', id)
      .eq('empresa_id', req.empresa_id)
      .maybeSingle();

    if (findError || !existingGasto) {
      res.status(404).json({ error: 'El gasto especificado no existe o no pertenece a tu taller.' });
      return;
    }

    const targetIngresoId = ingreso_id || null;
    const targetItemId = targetIngresoId ? (item_id || null) : null;

    if (targetIngresoId) {
      const validacion = await validarVinculo(req.empresa_id!, targetIngresoId, targetItemId);
      if (!validacion.ok) {
        res.status(validacion.status || 400).json({ error: validacion.error });
        return;
      }
    }

    const { data, error } = await supabase
      .from('taller_gastos')
      .update({
        ingreso_id: targetIngresoId,
        item_id: targetItemId,
        updated_at: new Date().toISOString()
      })
      .eq('id', id)
      .eq('empresa_id', req.empresa_id)
      .select(`
        id, fecha, descripcion, monto, proveedor, comprobante_url, tipo, notas,
        ingreso_id, item_id,
        taller_categorias_gastos(id, nombre, color, icono),
        taller_ingresos(id, estado, fecha_ingreso, taller_vehiculos(placa, marca, linea))
      `)
      .single();

    if (error) throw error;
    res.json(data);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};

/**
 * DELETE /api/gastos/:id
 */
export const deleteGasto = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const { error } = await supabase
      .from('taller_gastos')
      .delete()
      .eq('id', id)
      .eq('empresa_id', req.empresa_id);

    if (error) {
      // 23503 = violación de FK (ON DELETE RESTRICT): el gasto está vinculado
      // a comisiones liquidadas y no puede eliminarse directamente.
      if (error.code === '23503') {
        res.status(400).json({
          error: 'Este gasto corresponde a una liquidación de técnicos y no puede eliminarse.',
        });
        return;
      }
      throw error;
    }
    res.json({ ok: true });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};

// ─────────────────────────────────────────────────────────────────────────────
// GASTOS RECURRENTES (Plantillas)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * GET /api/gastos/recurrentes
 * Lista las plantillas de gastos recurrentes activas con su próxima fecha estimada.
 */
export const previewCalendarioGasto = (req: Request, res: Response): void => {
  const { frecuencia, calendario_pago, fecha, exacta, inicio, fin, calendario_desde } = req.body;
  if (!calendarioValido(frecuencia, calendario_pago) || !esFechaValida(fecha) ||
      [inicio, fin, calendario_desde].some(dia => dia != null && !esFechaValida(dia))) {
    res.status(400).json({ error: 'CALENDARIO_GASTO_INVALIDO' });
    return;
  }
  const vigencia = { inicio: inicio || fecha, fin, desde: calendario_desde };
  const programada = exacta ? fecha : proximoVencimiento(frecuencia, calendario_pago,
    vigencia.inicio, null, null, vigencia.desde).toISOString().slice(0, 10);
  const periodo = coberturaVigente(frecuencia, calendario_pago, programada, vigencia);
  if (!periodo) {
    res.status(400).json({ error: 'VENCIMIENTO_GASTO_INVALIDO' });
    return;
  }
  res.json({ fecha: programada, desde: periodo.desde, hasta: periodo.hasta });
};

function filtroPeriodo(desde: string, hasta: string, pagosDesde = desde, pagosHasta = hasta): string {
  return `and(periodo_desde.lte.${hasta},periodo_hasta.gte.${desde}),and(periodo_desde.is.null,fecha.gte.${pagosDesde},fecha.lte.${pagosHasta})`;
}

export const getRecurrentes = async (req: Request, res: Response): Promise<void> => {
  try {
    const { data, error } = await supabase
      .from('taller_gastos_recurrentes')
      .select(`
        id, nombre, monto_estimado, frecuencia, dia_del_mes, dia_semana, calendario_pago, calendario_desde, ultimo_vencimiento, ultimo_periodo_hasta, ultimo_vencimiento_calendario,
        activa, fecha_inicio, fecha_fin, ultimo_registro, notas,
        taller_categorias_gastos(id, nombre, color, icono)
      `)
      .eq('empresa_id', req.empresa_id)
      .eq('activa', true)
      .order('nombre');
    if (error) throw error;

    const hoy = bogotaToday(undefined, await getTallerTimezone(req.empresa_id!));

    const enriquecidas = (data || []).map((p: any) => {
      const proxima = calcularProximaFecha(p);
      const proximaStr = proxima ? proxima.toISOString().split('T')[0] : null;
      return {
        ...p,
        proxima_fecha: proximaStr,
        vencido: Boolean(proximaStr && proximaStr <= hoy),
      };
    });

    res.json(enriquecidas);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};

/**
 * GET /api/gastos/recurrentes/pendientes
 * Retorna plantillas activas cuyo próximo cobro ya venció sin registrar.
 * El frontend usa este endpoint para mostrar el banner de alerta.
 */
export const getPendientes = async (req: Request, res: Response): Promise<void> => {
  try {
    const { data: plantillas, error } = await supabase
      .from('taller_gastos_recurrentes')
      .select(`
        id, nombre, monto_estimado, frecuencia, dia_del_mes, dia_semana, calendario_pago, calendario_desde, ultimo_vencimiento, ultimo_periodo_hasta, ultimo_vencimiento_calendario,
        fecha_inicio, fecha_fin, ultimo_registro,
        taller_categorias_gastos(id, nombre, color)
      `)
      .eq('empresa_id', req.empresa_id)
      .eq('activa', true);

    if (error) throw error;

    const hoy = bogotaToday(undefined, await getTallerTimezone(req.empresa_id!));

    const pendientes = (plantillas || []).filter((p: any) => {
      const proxima = calcularProximaFecha(p);
      const proximaStr = proxima ? proxima.toISOString().split('T')[0] : null;
      return Boolean(proximaStr && proximaStr <= hoy);
    }).map((p: any) => ({
      ...p,
      proxima_fecha: calcularProximaFecha(p)?.toISOString().split('T')[0]
    }));

    res.json(pendientes);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};

/**
 * Helper: calcula la próxima fecha de cobro de una plantilla recurrente.
 * Utiliza aritmética de calendario UTC pura para evitar desbordamientos de fin de mes
 * (ej. 31 de octubre + 1 mes pasa a 30 de noviembre en lugar de saltar a 31 de diciembre).
 */
function calcularProximaFecha(plantilla: any): Date | null {
  if (plantilla.fecha_inicio && calendarioValido(plantilla.frecuencia, plantilla.calendario_pago)) {
    const proxima = proximoVencimiento(plantilla.frecuencia, plantilla.calendario_pago, plantilla.fecha_inicio,
      plantilla.ultimo_registro, plantilla.calendario_desde ? plantilla.ultimo_vencimiento_calendario : plantilla.ultimo_vencimiento,
      plantilla.calendario_desde);
    return plantilla.fecha_fin && proxima.toISOString().slice(0, 10) > plantilla.fecha_fin ? null : proxima;
  }
  const ultimoPago = plantilla.ultimo_vencimiento > (plantilla.ultimo_registro || '')
    ? plantilla.ultimo_vencimiento : plantilla.ultimo_registro;
  const baseStr = (ultimoPago || plantilla.fecha_inicio || '').split('T')[0];
  if (!baseStr || !/^\d{4}-\d{2}-\d{2}$/.test(baseStr)) return null;

  const [y, m, d] = baseStr.split('-').map(Number);

  switch (plantilla.frecuencia) {
    case 'diario': {
      const dt = new Date(Date.UTC(y, m - 1, d));
      dt.setUTCDate(dt.getUTCDate() + 1);
      return dt;
    }
    case 'semanal': {
      const dt = new Date(Date.UTC(y, m - 1, d));
      dt.setUTCDate(dt.getUTCDate() + 7);
      return dt;
    }
    case 'quincenal': {
      const dt = new Date(Date.UTC(y, m - 1, d));
      dt.setUTCDate(dt.getUTCDate() + 15);
      return dt;
    }
    case 'mensual': {
      let targetY = y;
      let targetM = m + 1; // siguiente mes (1-12)
      if (targetM > 12) {
        targetM = 1;
        targetY += 1;
      }
      // Días que tiene el mes destino
      const diasEnMesDestino = new Date(Date.UTC(targetY, targetM, 0)).getUTCDate();
      const targetDia = plantilla.dia_del_mes
        ? Math.min(Number(plantilla.dia_del_mes), diasEnMesDestino)
        : Math.min(d, diasEnMesDestino);
      return new Date(Date.UTC(targetY, targetM - 1, targetDia));
    }
    case 'anual': {
      const targetY = y + 1;
      const diasEnMesDestino = new Date(Date.UTC(targetY, m, 0)).getUTCDate();
      const targetDia = Math.min(d, diasEnMesDestino);
      return new Date(Date.UTC(targetY, m - 1, targetDia));
    }
    default:
      return null;
  }
}

/**
 * POST /api/gastos/recurrentes
 */
export const createRecurrente = async (req: Request, res: Response): Promise<void> => {
  try {
    const { nombre, categoria_id, monto_estimado, frecuencia, dia_del_mes, dia_semana, fecha_inicio, fecha_fin, notas } = req.body;
    if (!nombre?.trim() || !monto_estimado || !frecuencia) {
      res.status(400).json({ error: 'nombre, monto_estimado y frecuencia son obligatorios.' });
      return;
    }

    if (req.body.calendario_pago !== undefined && !calendarioValido(frecuencia, req.body.calendario_pago)) {
      res.status(400).json({ error: 'CALENDARIO_GASTO_INVALIDO' });
      return;
    }

    if (categoria_id) {
      const validacionCat = await validarCategoria(req.empresa_id!, categoria_id);
      if (!validacionCat.ok) {
        res.status(400).json({ error: validacionCat.error });
        return;
      }
    }
    const { data, error } = await supabase
      .from('taller_gastos_recurrentes')
      .insert([{
        empresa_id: req.empresa_id,
        nombre: nombre.trim(),
        categoria_id: categoria_id || null,
        monto_estimado: Number(monto_estimado),
        frecuencia,
        dia_del_mes: dia_del_mes || null,
        dia_semana: dia_semana ?? null,
        calendario_pago: req.body.calendario_pago ?? null,
        fecha_inicio: fecha_inicio || new Date().toISOString().split('T')[0],
        fecha_fin: fecha_fin || null,
        notas: notas?.trim() || null,
      }])
      .select()
      .single();
    if (error) throw error;
    res.status(201).json(data);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};

/**
 * PUT /api/gastos/recurrentes/:id
 */
export const updateRecurrente = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const { nombre, categoria_id, monto_estimado, frecuencia, dia_del_mes, fecha_inicio, activa, fecha_fin, notas } = req.body;

    if (!nombre?.trim() || !monto_estimado || !frecuencia) {
      res.status(400).json({ error: 'nombre, monto_estimado y frecuencia son obligatorios.' });
      return;
    }

    if (req.body.calendario_pago != null && !calendarioValido(frecuencia, req.body.calendario_pago)) {
      res.status(400).json({ error: 'CALENDARIO_GASTO_INVALIDO' });
      return;
    }

    if (categoria_id) {
      const validacionCat = await validarCategoria(req.empresa_id!, categoria_id);
      if (!validacionCat.ok) {
        res.status(400).json({ error: validacionCat.error });
        return;
      }
    }

    const { data: anterior, error: errorAnterior } = await supabase
      .from('taller_gastos_recurrentes')
      .select('frecuencia, calendario_pago, fecha_inicio, ultimo_periodo_hasta')
      .eq('empresa_id', req.empresa_id)
      .eq('id', id)
      .maybeSingle();
    if (errorAnterior) throw errorAnterior;
    if (!anterior) {
      res.status(404).json(plantillaInexistente);
      return;
    }
    const previo = anterior.calendario_pago;
    const calendario = req.body.calendario_pago === undefined ? previo : req.body.calendario_pago;
    if (calendario && !calendarioValido(frecuencia, calendario)) {
      res.status(400).json({ error: 'CALENDARIO_GASTO_INVALIDO' });
      return;
    }
    const cambioCalendario = calendario && (
      frecuencia !== anterior.frecuencia || (fecha_inicio && fecha_inicio !== anterior.fecha_inicio) ||
      !calendarioValido(anterior.frecuencia, previo) || calendario.anterior !== previo.anterior ||
      calendario.inicioSemana !== previo.inicioSemana || calendario.inicioAnio !== previo.inicioAnio ||
      calendario.mesPago !== previo.mesPago || calendario.dias.join(',') !== previo.dias.join(',')
    );
    const hasta = anterior.ultimo_periodo_hasta;
    const desde = cambioCalendario && hasta ? diaSiguiente(hasta) : null;
    if (desde && req.body.confirmar_calendario_hasta !== hasta) {
      res.status(409).json({ error: 'CALENDARIO_CONFIRMACION_REQUERIDA', params: { hasta, desde } });
      return;
    }

    const updatePayload: Record<string, any> = {
      nombre: nombre.trim(),
      categoria_id: categoria_id || null,
      monto_estimado: Number(monto_estimado),
      frecuencia,
      notas: typeof notas === 'string' ? notas.trim() || null : null,
    };
    if (dia_del_mes !== undefined) updatePayload.dia_del_mes = dia_del_mes ? Number(dia_del_mes) : null;
    if (req.body.calendario_pago !== undefined) updatePayload.calendario_pago = req.body.calendario_pago;
    if (fecha_inicio) updatePayload.fecha_inicio = fecha_inicio;
    if (fecha_fin !== undefined) updatePayload.fecha_fin = fecha_fin || null;
    if (activa !== undefined) updatePayload.activa = Boolean(activa);

    if (desde || req.body.calendario_pago === null) {
      updatePayload.calendario_desde = desde;
      updatePayload.ultimo_vencimiento_calendario = null;
    }
    let query = supabase.from('taller_gastos_recurrentes').update(updatePayload)
      .eq('id', id)
      .eq('empresa_id', req.empresa_id);
    if (cambioCalendario) {
      query = hasta ? query.eq('ultimo_periodo_hasta', hasta) : query.is('ultimo_periodo_hasta', null);
    }
    const { data, error } = await query.select(`
        id, nombre, monto_estimado, frecuencia, dia_del_mes, dia_semana, calendario_pago, calendario_desde, ultimo_vencimiento, ultimo_periodo_hasta, ultimo_vencimiento_calendario,
        activa, fecha_inicio, fecha_fin, ultimo_registro, notas,
        taller_categorias_gastos(id, nombre, color, icono)
      `).maybeSingle();
    if (error) throw error;
    if (!data) {
      res.status(409).json({ error: 'CALENDARIO_CAMBIO_CONCURRENTE' });
      return;
    }
    res.json(data);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};

/**
 * DELETE /api/gastos/recurrentes/:id
 * Desactiva la plantilla (soft-delete).
 */
export const deleteRecurrente = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const { error } = await supabase
      .from('taller_gastos_recurrentes')
      .update({ activa: false })
      .eq('id', id)
      .eq('empresa_id', req.empresa_id);
    if (error) throw error;
    res.json({ ok: true });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};
