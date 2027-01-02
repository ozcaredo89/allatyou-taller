import type { Request, Response } from 'express';
import { seguimientoDb } from '../config/seguimientoDb';

export function cajaEndpoint(handler: (req: Request, res: Response) => Promise<void>) {
  return async (req: Request, res: Response) => {
    try {
      await handler(req, res);
    } catch (error) {
      const { code, message } = error as { code?: string; message?: string };
      if (code === '23505') { res.status(409).json({ error: 'caja_duplicado' }); return; }
      if (code === '40001') { res.status(409).json({ error: 'caja_saldo_cambio' }); return; }
      if (code === 'P0002' || /^(22|23)/.test(code ?? '')) {
        res.status(code === 'P0002' ? 404 : 400).json({ error: message?.startsWith('caja_') ? message : 'caja_datos_invalidos' });
        return;
      }
      console.error('[Caja]', error);
      res.status(503).json({ error: 'caja_no_disponible' });
    }
  };
}

const consulta = (sql: string, params: unknown[]) => seguimientoDb().query(sql, params);

export const opciones = cajaEndpoint(async (req, res) => {
  const { rows: [resultado] } = await consulta(
    `SELECT caja_desde::text, caja_hoy(id)::text AS hoy,
      coalesce((SELECT jsonb_agg(to_jsonb(c)-'orden' ORDER BY c.orden, c.nombre)
        FROM (SELECT id,nombre,tipo,detalle,es_predeterminada,orden FROM taller_cuentas_dinero
          WHERE empresa_id=$1 AND activa) c), '[]') AS cuentas
     FROM taller_empresas WHERE id=$1`, [req.empresa_id]);
  res.json(resultado ?? { caja_desde: null, cuentas: [] });
});

export const inicio = cajaEndpoint(async (req, res) => {
  const { rows: [resultado] } = await consulta(
    `SELECT caja_desde::text, caja_hoy(id)::text AS hoy, NOT (
      EXISTS(SELECT 1 FROM taller_movimientos_dinero WHERE empresa_id=$1)

    ) AS editable FROM taller_empresas WHERE id=$1`, [req.empresa_id]);
  res.json(resultado);
});

export const editarInicio = cajaEndpoint(async (req, res) => {
  const { rows: [resultado] } = await consulta('SELECT caja_fijar_inicio($1,$2)::text AS caja_desde',
    [req.empresa_id, req.body?.caja_desde]);
  res.json(resultado);
});

export const listarCuentas = (saldos = false) => cajaEndpoint(async (req, res) => {
  const tabla = saldos ? 'taller_cuentas_saldos' : 'taller_cuentas_dinero';
  const { rows } = await consulta(`SELECT to_jsonb(c) AS cuenta FROM ${tabla} c
    WHERE empresa_id=$1 ORDER BY activa DESC, orden, nombre`, [req.empresa_id]);
  res.json(rows.map(r => r.cuenta));
});

export const guardarCuenta = (archivar = false) => cajaEndpoint(async (req, res) => {
  const campos = ['nombre','tipo','titular','detalle','saldo_inicial','fecha_saldo_inicial','color','icono','orden','es_predeterminada','activa','caja_desde'];
  const datos = archivar ? { activa: false } :
    Object.fromEntries(Object.entries(req.body ?? {}).filter(([campo]) => campos.includes(campo)));
  const { rows: [resultado] } = await consulta('SELECT to_jsonb(caja_guardar_cuenta($1,$2,$3)) AS cuenta',
    [req.empresa_id, req.params.id ?? null, JSON.stringify(datos)]);
  res.json(resultado.cuenta);
});

export const listarMovimientos = cajaEndpoint(async (req, res) => {
  const { desde, hasta, cuenta_id } = req.query;
  const page = Number(req.query.page ?? 1);
  if (!Number.isSafeInteger(page) || page < 1 || page > 100000 ||
      [desde,hasta].some(v => v !== undefined && (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v))) ||
      (desde && hasta && String(desde) > String(hasta))) {
    res.status(400).json({ error: 'caja_datos_invalidos' }); return;
  }
  const size = 50;
  const { rows: [resultado] } = await consulta(
    `WITH filtrados AS MATERIALIZED (
       SELECT * FROM taller_caja_movimientos WHERE empresa_id=$1
         AND ($2::date IS NULL OR fecha >= $2) AND ($3::date IS NULL OR fecha <= $3)
         AND ($4::uuid IS NULL OR cuenta_id=$4)
     ), pagina AS (SELECT * FROM filtrados ORDER BY fecha DESC,created_at DESC,id DESC LIMIT $5 OFFSET $6)
     SELECT coalesce((SELECT jsonb_agg(p ORDER BY fecha DESC,created_at DESC,id DESC) FROM pagina p),'[]') AS movimientos,
       (SELECT count(*)::int FROM filtrados) AS total,caja_resumen($1,$2,$3,$4) AS resumen`,
    [req.empresa_id, desde, hasta, cuenta_id, size, (page - 1) * size]);
  res.json({ ...resultado, page, size });
});

export const porCobrar = cajaEndpoint(async (req, res) => {
  const { rows } = await consulta(`SELECT id,placa,pendiente::float8 FROM taller_caja_por_cobrar
    WHERE empresa_id=$1 ORDER BY pendiente DESC,id`, [req.empresa_id]);
  res.json(rows);
});

export const registrarMovimiento = (transferencia = false) => cajaEndpoint(async (req, res) => {
  const { cuenta_id, destino_id, tipo, monto, concepto, notas, operacion_id, saldo_esperado } = req.body ?? {};
  await consulta('SELECT caja_registrar_movimiento($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
    [req.empresa_id, cuenta_id, transferencia ? destino_id : null, transferencia ? 'transferencia' : tipo,
      monto, concepto, notas, req.user_email, operacion_id, saldo_esperado]);
  res.sendStatus(201);
});

export const anularMovimiento = cajaEndpoint(async (req, res) => {
  await consulta('SELECT caja_anular($1,$2,$3)', [req.empresa_id, req.params.id, req.body?.motivo]);
  res.sendStatus(204);
});

export const registrarPago = cajaEndpoint(async (req, res) => {
  const { pagos, notas, operacion_id } = req.body ?? {};
  await consulta('SELECT caja_abonar($1,$2,$3,$4,$5,$6)',
    [req.empresa_id, req.params.id, JSON.stringify(pagos ?? null), notas, req.user_email, operacion_id]);
  res.sendStatus(201);
});

export const listarPagos = cajaEndpoint(async (req, res) => {
  const { rows: [orden] } = await consulta(
    `SELECT i.id,i.estado_pago,i.total_pagado::float8,i.fecha_pago,i.notas_pago,
       coalesce((SELECT jsonb_agg(m ORDER BY m.created_at DESC,m.id)
        FROM taller_caja_movimientos m WHERE m.empresa_id=i.empresa_id AND m.ingreso_id=i.id
        AND m.origen='pago_orden'),'[]') AS pagos
     FROM taller_ingresos i WHERE i.empresa_id=$1 AND i.id=$2`, [req.empresa_id, req.params.id]);
  if (!orden) { res.sendStatus(404); return; }
  res.json(orden);
});
