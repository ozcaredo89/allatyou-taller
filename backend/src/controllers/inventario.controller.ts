import { NextFunction, Request, Response } from 'express';
import { seguimientoDb } from '../config/seguimientoDb';
import { consultarVentasMostrador } from '../services/ventasMostrador.service';
import { bogotaToday } from '../utils/dateUtils';
import { resumirAceites, sugerirAceite } from '../services/aceites.service';

const PAGE_SIZE = 100;
const TIPOS = ['ENTRADA', 'AJUSTE', 'SALIDA_VENTA', 'SALIDA_ORDEN', 'ANULACION'];
const BASES_ACEITE = ['mineral', 'semisintetico', 'sintetico', 'full_sintetico', 'atf'];
const ESTADOS_HERRAMIENTA = ['operativa', 'mantenimiento', 'baja'];

export async function sugerenciaAceite(req: Request, res: Response) {
  const id = req.query.vehiculo_id;
  if (typeof id !== 'string' || !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id)) {
    res.status(400).json({ error: 'Selecciona un vehículo válido.' });
    return;
  }
  res.json(await sugerirAceite(req.empresa_id!, id));
}

export async function resumenAceites(req: Request, res: Response) {
  const { desde, hasta } = req.query;
  const fecha = /^\d{4}-\d{2}-\d{2}$/;
  if (typeof desde !== 'string' || typeof hasta !== 'string' || !fecha.test(desde) || !fecha.test(hasta) || desde > hasta) {
    res.status(400).json({ error: 'Selecciona un rango de fechas válido.' });
    return;
  }
  res.json(await resumirAceites(req.empresa_id!, desde, hasta));
}

function responderError(res: Response, error: { code?: string; message: string }) {
  const status = error.code === '23505' || error.code === '40001' ? 409
    : error.code === 'P0002' ? 404
    : /^(22|23)/.test(error.code || '') ? 400 : 500;
  res.status(status).json({ error: status >= 500 ? 'No se pudo consultar o actualizar el inventario.' : error.message });
}

export function manejarErrorInventario(error: Error, _req: Request, res: Response, _next: NextFunction) {
  console.error('[inventario]', error.message);
  responderError(res, error);
}

export async function listarItems(req: Request, res: Response) {
  const { rows } = await seguimientoDb().query(
    `SELECT producto || jsonb_build_object('aceite_ordenes_abiertas', coalesce(a.abiertos, 0),
                                           'stock_pendiente_entrega', coalesce(a.pendientes, 0),
                                           'presentacion_bloqueada', (producto->>'stock_actual')::numeric <> 0 OR EXISTS (
                                             SELECT 1 FROM public.taller_inventario_movimientos m
                                             WHERE m.empresa_id=$1 AND m.item_id=(producto->>'id')::uuid
                                           )) AS producto
     FROM public.consultar_inventario($1) AS producto
     LEFT JOIN public.consultar_aceite_por_descontar($1) a ON a.item_id::text = producto->>'id'`,
    [req.empresa_id]
  );
  res.json(rows.map(row => row.producto));
}

function normalizarViscosidad(valor: unknown): string | null {
  if (typeof valor !== 'string') return null;
  const limpio = valor.trim().toUpperCase();
  if (!limpio) return null;
  const multi = limpio.match(/^([0-9]{1,2})\s*W\s*-?\s*([0-9]{2})$/);
  if (multi) return `${multi[1]}W-${multi[2]}`;
  const mono = limpio.match(/^SAE\s*([0-9]{1,2})$/);
  if (mono) return `SAE ${mono[1]}`;
  return limpio;
}

export async function guardarItem(req: Request, res: Response) {
  const body = req.body ?? {};
  const esGranel = body.es_granel === true;
  const tipo = body.tipo_producto ?? (esGranel ? 'aceite' : 'repuesto');
  const viscosidad = normalizarViscosidad(body.viscosidad);
  const base = body.base_aceite || null;
  const texto = (valor: unknown) => typeof valor === 'string' ? valor.trim() || null : null;
  if (!['repuesto','aceite'].includes(tipo) || (esGranel && tipo !== 'aceite') ||
      (tipo === 'aceite' && ((viscosidad && !/^([0-9]{1,2}W-[0-9]{2}|SAE [0-9]{1,2})$/.test(viscosidad)) ||
        (base && !BASES_ACEITE.includes(base)) || (!esGranel &&
          (body.unidad !== 'und' || !Number.isFinite(body.contenido_litros) || body.contenido_litros < 0.001))))) {
    res.status(400).json({ error: 'Revisa el tipo, la viscosidad, la base y la presentación del aceite.' });
    return;
  }
  if ((body.es_granel !== undefined && typeof body.es_granel !== 'boolean') ||
      (esGranel && (body.unidad !== 'litro' || !Number.isFinite(body.capacidad_envase) || body.capacidad_envase <= 0))) {
    res.status(400).json({ error: 'El producto a granel requiere unidad litro y una capacidad de envase mayor que cero.' });
    return;
  }
  if (typeof body.codigo !== 'string' || !body.codigo.trim() ||
      typeof body.nombre !== 'string' || !body.nombre.trim() ||
      !['und', 'litro', 'galón'].includes(body.unidad) ||
      typeof body.precio_venta !== 'number' || body.precio_venta < 0 ||
      typeof body.stock_minimo !== 'number' || body.stock_minimo < 0 ||
      (body.activo !== undefined && typeof body.activo !== 'boolean')) {
    res.status(400).json({ error: 'Completa el código, nombre, unidad, precio y stock mínimo.' });
    return;
  }

  const stockInicial = req.params.id || body.stock_inicial === undefined || body.stock_inicial === null || body.stock_inicial === 0
    ? null : { cantidad: body.stock_inicial, costo: body.costo_inicial, presentacion: body.presentacion_inicial };
  if (stockInicial && (!Number.isFinite(stockInicial.cantidad) || stockInicial.cantidad < 0.001 ||
      !Number.isFinite(stockInicial.costo) || stockInicial.costo < 0 ||
      (esGranel ? !PRESENTACIONES_GRANEL.includes(stockInicial.presentacion) : stockInicial.presentacion != null))) {
    res.status(400).json({ error: 'El stock inicial requiere cantidad, costo unitario y, en granel, la presentación.' });
    return;
  }

  const valores = [
    req.empresa_id, body.codigo.trim(), body.nombre.trim(),
    typeof body.categoria === 'string' ? body.categoria.trim() || null : null,
    body.unidad, body.precio_venta, body.stock_minimo, body.activo ?? true, esGranel, esGranel ? body.capacidad_envase : null,
  ];
  const atributos = [tipo, tipo === 'aceite' ? viscosidad : null, tipo === 'aceite' ? base : null,
    tipo === 'aceite' ? texto(body.marca) : null, tipo === 'aceite' ? texto(body.especificacion) : null,
    tipo === 'aceite' && !esGranel ? body.contenido_litros : null];
  const { rows } = req.params.id
    ? await seguimientoDb().query(
      `UPDATE public.taller_inventario_items
       SET codigo=$2, nombre=$3, categoria=$4, unidad=$5, precio_venta=$6, stock_minimo=$7, activo=$8,
           es_granel=$9, capacidad_envase=$10, tipo_producto=$11, viscosidad=$12,
           base_aceite=$13, marca=$14, especificacion=$15, contenido_litros=$16
       WHERE empresa_id=$1 AND id=$17
         AND ((unidad=$5 AND es_granel=$9 AND capacidad_envase IS NOT DISTINCT FROM $10::numeric(12,3)
           AND contenido_litros IS NOT DISTINCT FROM $16::numeric(12,3)) OR (stock_actual=0 AND NOT EXISTS (
           SELECT 1 FROM public.taller_inventario_movimientos m WHERE m.empresa_id=$1 AND m.item_id=$17
         )))
       RETURNING to_jsonb(taller_inventario_items) AS producto`,
      [...valores, ...atributos, req.params.id]
    )
    : await crearConStock(req, stockInicial, esGranel,
      `INSERT INTO public.taller_inventario_items
       (empresa_id,codigo,nombre,categoria,unidad,precio_venta,stock_minimo,activo,es_granel,capacidad_envase,
        tipo_producto,viscosidad,base_aceite,marca,especificacion,contenido_litros)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING to_jsonb(taller_inventario_items) AS producto`,
      [...valores, ...atributos]
    );
  if (!rows.length) {
    const { rowCount } = await seguimientoDb().query(
      'SELECT 1 FROM public.taller_inventario_items WHERE empresa_id=$1 AND id=$2', [req.empresa_id, req.params.id]
    );
    if (rowCount) {
      res.status(409).json({ error: 'La unidad y la presentación no se pueden cambiar porque el producto tiene stock o movimientos. Crea otro producto para usar una presentación distinta.' });
      return;
    }
    return responderError(res, { code: 'P0002', message: 'Producto no encontrado.' });
  }
  res.status(req.params.id ? 200 : 201).json(rows[0].producto);
}

const PRESENTACIONES_GRANEL = ['tambor', 'galón', 'litro', 'cuarto'];

// Crea el producto y su entrada de stock inicial en una sola transacción: si la entrada falla, no queda el producto.
async function crearConStock(
  req: Request, stock: { cantidad: number; costo: number; presentacion?: string } | null, esGranel: boolean,
  sql: string, valores: unknown[],
) {
  if (!stock) return seguimientoDb().query(sql, valores);
  const db = await seguimientoDb().connect();
  try {
    await db.query('BEGIN');
    const { rows } = await db.query(sql, valores);
    const datos = esGranel
      ? { presentacion: stock.presentacion, cantidad_presentacion: stock.cantidad, costo_presentacion: stock.costo }
      : { cantidad: stock.cantidad, costo_unitario: stock.costo };
    await db.query('SELECT caja_movimiento_inventario($1,$2,$3,$4,$5)', [req.empresa_id, rows[0].producto.id, 'ENTRADA',
      JSON.stringify({ ...datos, notas: 'Stock inicial', operacion_id: crypto.randomUUID() }), req.user_email]);
    const { rows: final } = await db.query(
      'SELECT to_jsonb(i) AS producto FROM public.taller_inventario_items i WHERE empresa_id=$1 AND id=$2',
      [req.empresa_id, rows[0].producto.id]);
    await db.query('COMMIT');
    return { rows: final };
  } catch (error) {
    await db.query('ROLLBACK');
    throw error;
  } finally { db.release(); }
}

export async function convertirRepuestoAAceite(req: Request, res: Response) {
  const id = req.params.id;
  if (typeof id !== 'string' || !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id)) {
    res.status(400).json({ error: 'Selecciona un producto válido.' });
    return;
  }
  const body = req.body ?? {};
  const esGranel = body.es_granel === true;
  const viscosidad = normalizarViscosidad(body.viscosidad);
  const base = body.base_aceite || null;
  const texto = (valor: unknown) => (typeof valor === 'string' ? valor.trim() || null : null);
  if ((viscosidad && !/^([0-9]{1,2}W-[0-9]{2}|SAE [0-9]{1,2})$/.test(viscosidad)) ||
      (base && !BASES_ACEITE.includes(base)) ||
      (!esGranel && (!Number.isFinite(body.contenido_litros) || body.contenido_litros < 0.001)) ||
      (esGranel && (!Number.isFinite(body.capacidad_envase) || body.capacidad_envase <= 0))) {
    res.status(400).json({ error: 'Revisa el tipo, la viscosidad, la base y la presentación del aceite.' });
    return;
  }
  const { rows: [actual] } = await seguimientoDb().query<{ tipo_producto: string; unidad: string }>(
    'SELECT tipo_producto, unidad FROM public.taller_inventario_items WHERE empresa_id=$1 AND id=$2',
    [req.empresa_id, id]
  );
  if (!actual) return responderError(res, { code: 'P0002', message: 'Producto no encontrado.' });
  if (actual.tipo_producto !== 'repuesto') {
    res.status(409).json({ error: 'Este producto ya está registrado como aceite.' });
    return;
  }
  if (esGranel && actual.unidad !== 'litro') {
    res.status(400).json({ error: 'Solo los repuestos medidos en litros pueden convertirse a aceite a granel.' });
    return;
  }
  const unidadDestino = esGranel ? 'litro' : 'und';
  const { rows: [actualizado] } = await seguimientoDb().query(
    `UPDATE public.taller_inventario_items
     SET tipo_producto='aceite', unidad=$3, es_granel=$4, capacidad_envase=$5,
         viscosidad=$6, base_aceite=$7, marca=$8, especificacion=$9, contenido_litros=$10,
         nombre=coalesce($11, nombre), categoria=coalesce($12, categoria),
         precio_venta=coalesce($13, precio_venta), stock_minimo=coalesce($14, stock_minimo),
         activo=coalesce($15, activo)
     WHERE empresa_id=$1 AND id=$2 AND tipo_producto='repuesto'
     RETURNING to_jsonb(taller_inventario_items) AS producto`,
    [
      req.empresa_id, id, unidadDestino, esGranel, esGranel ? body.capacidad_envase : null,
      viscosidad, base, texto(body.marca), texto(body.especificacion),
      esGranel ? null : body.contenido_litros,
      texto(body.nombre), texto(body.categoria),
      typeof body.precio_venta === 'number' && body.precio_venta >= 0 ? body.precio_venta : null,
      typeof body.stock_minimo === 'number' && body.stock_minimo >= 0 ? body.stock_minimo : null,
      typeof body.activo === 'boolean' ? body.activo : null,
    ]
  );
  if (!actualizado) return responderError(res, { code: 'P0002', message: 'Producto no encontrado.' });
  res.json(actualizado.producto);
}

export async function desactivarItem(req: Request, res: Response) {
  const id = req.params.id;
  if (typeof id !== 'string' || !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id)) {
    res.status(400).json({ error: 'Selecciona un producto válido.' });
    return;
  }
  if (req.query.permanente === '1') {
    const { rowCount } = await seguimientoDb().query(
      `DELETE FROM public.taller_inventario_items
       WHERE empresa_id=$1 AND id=$2 AND stock_actual=0
         AND NOT EXISTS (SELECT 1 FROM public.taller_inventario_movimientos m WHERE m.empresa_id=$1 AND m.item_id=$2)`,
      [req.empresa_id, id]
    );
    if (!rowCount) {
      const { rowCount: existe } = await seguimientoDb().query(
        'SELECT 1 FROM public.taller_inventario_items WHERE empresa_id=$1 AND id=$2',
        [req.empresa_id, id]
      );
      if (existe) {
        res.status(409).json({ error: 'No se puede eliminar porque tiene stock o movimientos. Desactívalo para ocultarlo.' });
        return;
      }
      return responderError(res, { code: 'P0002', message: 'Producto no encontrado.' });
    }
    res.sendStatus(204);
    return;
  }
  const { rowCount } = await seguimientoDb().query(
    'UPDATE public.taller_inventario_items SET activo=false WHERE empresa_id=$1 AND id=$2',
    [req.empresa_id, id]
  );
  if (!rowCount) return responderError(res, { code: 'P0002', message: 'Producto no encontrado.' });
  res.sendStatus(204);
}

export async function listarMovimientos(req: Request, res: Response) {
  const { tipo, item_id, desde, hasta } = req.query;
  const pagina = Number(req.query.pagina ?? 1);
  const fecha = /^\d{4}-\d{2}-\d{2}$/;
  if (!Number.isSafeInteger(pagina) || pagina < 1 || pagina > 100000 ||
      (tipo !== undefined && (typeof tipo !== 'string' || !TIPOS.includes(tipo))) ||
      (item_id !== undefined && typeof item_id !== 'string') ||
      [desde, hasta].some(value => value !== undefined && (typeof value !== 'string' || !fecha.test(value)))) {
    res.status(400).json({ error: 'Los filtros de movimientos son inválidos.' });
    return;
  }
  const { rows: [resultado] } = await seguimientoDb().query(
    `WITH filtrados AS (
       SELECT m.* FROM public.taller_inventario_movimientos m
       WHERE m.empresa_id=$1 AND ($2::text IS NULL OR m.tipo=$2) AND ($3::uuid IS NULL OR m.item_id=$3)
         AND ($4::date IS NULL OR m.created_at >= ($4::date::timestamp AT TIME ZONE 'America/Bogota'))
         AND ($5::date IS NULL OR m.created_at < (($5::date + 1)::timestamp AT TIME ZONE 'America/Bogota'))
     ), pagina AS (
       SELECT m.*, jsonb_build_object('codigo', i.codigo, 'nombre', i.nombre) AS taller_inventario_items,
         EXISTS (SELECT 1 FROM public.taller_inventario_movimientos a
           WHERE a.empresa_id=m.empresa_id AND a.anula_movimiento_id=m.id) AS anulado
       FROM filtrados m JOIN public.taller_inventario_items i ON i.empresa_id=m.empresa_id AND i.id=m.item_id
       ORDER BY m.created_at DESC, m.id DESC LIMIT $6 OFFSET $7
     )
     SELECT coalesce((SELECT jsonb_agg(p ORDER BY p.created_at DESC, p.id DESC) FROM pagina p), '[]') AS movimientos,
       (SELECT count(*) FROM filtrados) AS total`,
    [req.empresa_id, tipo, item_id, desde, hasta, PAGE_SIZE, (pagina - 1) * PAGE_SIZE]
  );
  res.json({ movimientos: resultado.movimientos, paginas: Math.ceil(Number(resultado.total) / PAGE_SIZE) });
}

async function moverStock(req: Request, item: string, tipo: string, datos: object) {
  const { rows: [resultado] } = await seguimientoDb().query(
    'SELECT caja_movimiento_inventario($1,$2,$3,$4,$5) AS movimiento',
    [req.empresa_id, item, tipo, JSON.stringify(datos), req.user_email]
  );
  return resultado?.movimiento ?? null;
}

export async function registrarMovimiento(req: Request, res: Response) {
  const { tipo, item_id, cantidad, costo_unitario, precio_unitario, registrar_gasto, proveedor, factura_ref, notas, operacion_id } = req.body ?? {};
  if (!['ENTRADA', 'AJUSTE', 'SALIDA_VENTA'].includes(tipo) || typeof item_id !== 'string') {
    res.status(400).json({ error: 'Selecciona un producto y un tipo de movimiento válido.' });
    return;
  }
  const movimiento = await moverStock(req, item_id, tipo, {
    cantidad, costo_unitario, precio_unitario, registrar_gasto, proveedor, factura_ref, notas, operacion_id, cuenta_id: req.body.cuenta_id,
    presentacion: req.body.presentacion, cantidad_presentacion: req.body.cantidad_presentacion,
    costo_presentacion: req.body.costo_presentacion,
    unidad_captura_venta: req.body.unidad_captura_venta,
    cantidad_captura_venta: req.body.cantidad_captura_venta,
    precio_captura_venta: req.body.precio_captura_venta,
    stock_medido: req.body.stock_medido, stock_esperado: req.body.stock_esperado,
    litros_despachados_sin_descontar: req.body.litros_despachados_sin_descontar,
    por_descontar_esperado: req.body.por_descontar_esperado,
  });
  res.status(201).json(movimiento);
}

export async function anularMovimiento(req: Request, res: Response) {
  const { rows: [original] } = await seguimientoDb().query(
    'SELECT item_id, tipo FROM public.taller_inventario_movimientos WHERE empresa_id=$1 AND id=$2',
    [req.empresa_id, req.params.id]
  );
  if (!original) return responderError(res, { code: 'P0002', message: 'Movimiento no encontrado.' });
  if (original.tipo === 'SALIDA_VENTA' && req.user?.rol !== 'admin') {
    res.status(403).json({ error: 'caja_anular_venta_admin' }); return;
  }
  if (original.tipo === 'SALIDA_ORDEN' || original.tipo === 'ANULACION') {
    res.status(400).json({ error: 'Para revertir una salida de orden, modifica, cancela o reabre la orden.' });
    return;
  }
  const movimiento = await moverStock(req, original.item_id, 'ANULACION', {
    anula_movimiento_id: req.params.id, notas: req.body?.notas,
  });
  res.json(movimiento);
}

export async function listarDescuentosPendientes(req: Request, res: Response) {
  const pagina = Number(req.query.pagina ?? 1);
  if (!Number.isSafeInteger(pagina) || pagina < 1 || pagina > 100000) {
    res.status(400).json({ error: 'Página inválida.' });
    return;
  }
  const { rows: [resultado] } = await seguimientoDb().query(
    `WITH pendientes AS MATERIALIZED (SELECT * FROM public.consultar_descuentos_pendientes($1)),
       pagina AS (SELECT * FROM pendientes LIMIT $2 OFFSET $3)
     SELECT coalesce((SELECT jsonb_agg(p) FROM pagina p), '[]') AS pendientes,
       (SELECT count(*) FROM pendientes) AS total`,
    [req.empresa_id, PAGE_SIZE, (pagina - 1) * PAGE_SIZE]
  );
  res.json({ pendientes: resultado.pendientes, paginas: Math.ceil(Number(resultado.total) / PAGE_SIZE) });
}

export async function resumirVentasMostradorHoy(req: Request, res: Response) {
  const hoy = bogotaToday();
  try {
    const ventas = await consultarVentasMostrador(req.empresa_id!, hoy, hoy);
    const ingreso = ventas.reduce((total, venta) => total + Number(venta.ingreso), 0);
    const costo = ventas.reduce((total, venta) => total + Number(venta.costo), 0);
    res.json({ ventas: ventas.length, ingreso, utilidad: Math.round((ingreso - costo) * 100) / 100 });
  } catch (error) {
    console.error('[resumirVentasMostradorHoy]', error);
    res.status(500).json({ error: 'No se pudieron consultar las ventas de mostrador.' });
  }
}

export async function listarHerramientas(req: Request, res: Response) {
  const { rows } = await seguimientoDb().query(
    `SELECT id, codigo, nombre, marca, cantidad, estado, ubicacion, valor_estimado, notas, created_at, updated_at
     FROM public.taller_herramientas WHERE empresa_id=$1 ORDER BY nombre ASC, codigo ASC`,
    [req.empresa_id]
  );
  res.json(rows);
}

export async function guardarHerramienta(req: Request, res: Response) {
  const body = req.body ?? {};
  const id = req.params.id;
  if (id !== undefined && (typeof id !== 'string' || !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id))) {
    res.status(400).json({ error: 'Selecciona una herramienta válida.' });
    return;
  }
  const codigo = typeof body.codigo === 'string' ? body.codigo.trim() : '';
  const nombre = typeof body.nombre === 'string' ? body.nombre.trim() : '';
  const estado = typeof body.estado === 'string' ? body.estado : 'operativa';
  const cantidad = Number(body.cantidad ?? 1);
  const valor = Number(body.valor_estimado ?? 0);
  const texto = (v: unknown) => (typeof v === 'string' ? v.trim() || null : null);
  if (!codigo || !nombre || !ESTADOS_HERRAMIENTA.includes(estado) ||
      !Number.isInteger(cantidad) || cantidad < 0 || !Number.isFinite(valor) || valor < 0) {
    res.status(400).json({ error: 'Completa el código, nombre, cantidad y valor válido de la herramienta.' });
    return;
  }
  const params = [req.empresa_id, codigo, nombre, texto(body.marca), cantidad, estado, texto(body.ubicacion), valor, texto(body.notas)];
  const { rows } = id
    ? await seguimientoDb().query(
      `UPDATE public.taller_herramientas
       SET codigo=$2, nombre=$3, marca=$4, cantidad=$5, estado=$6, ubicacion=$7, valor_estimado=$8, notas=$9, updated_at=now()
       WHERE empresa_id=$1 AND id=$10 RETURNING *`,
      [...params, id]
    )
    : await seguimientoDb().query(
      `INSERT INTO public.taller_herramientas (empresa_id,codigo,nombre,marca,cantidad,estado,ubicacion,valor_estimado,notas)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
      params
    );
  if (!rows.length) return responderError(res, { code: 'P0002', message: 'Herramienta no encontrada.' });
  res.status(id ? 200 : 201).json(rows[0]);
}

export async function eliminarHerramienta(req: Request, res: Response) {
  const id = req.params.id;
  if (typeof id !== 'string' || !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id)) {
    res.status(400).json({ error: 'Selecciona una herramienta válida.' });
    return;
  }
  const { rowCount } = await seguimientoDb().query(
    'DELETE FROM public.taller_herramientas WHERE empresa_id=$1 AND id=$2',
    [req.empresa_id, id]
  );
  if (!rowCount) return responderError(res, { code: 'P0002', message: 'Herramienta no encontrada.' });
  res.sendStatus(204);
}
