import { Request, Response } from 'express';
import { seguimientoDb } from '../config/seguimientoDb';
import { getTallerTimezone } from './regional.controller';
import { cargarGastos, getIngresosEntregadosEnRango } from '../services/finanzas';
import { consultarVentasMostrador } from '../services/ventasMostrador.service';
import { bogotaToday, toBogotaDateStr } from '../utils/dateUtils';
import { restarDiasStr } from '../utils/gastosProrrateo';
import { proyectar, mes, Serie } from '../utils/proyeccion';

const total = (items: any[] = []) => (items || []).reduce((n, i) => n + Number(i.total || 0), 0);

// Costos por orden, incluso si el gasto se pagó fuera del rango de entrega.
// La comisión se atribuye al técnico una vez, aunque ya tenga liquidación.
async function costos(empresa: string, ordenes: any[]) {
  const mapa = new Map<string, any>();
  for (let i = 0; i < ordenes.length; i += 250) {
    const { rows } = await seguimientoDb().query(
      `
 select o.id, t.comision, t.asignados, g.costo, g.items, s.inventario
 from taller_ingresos o
 cross join lateral (select sum(monto_comision)::float8 comision,bool_and(monto_comision is not null) asignados
 from taller_ingresos_tecnicos where ingreso_id=o.id) t
 cross join lateral (select coalesce(sum(valor),0)::float8 costo,jsonb_object_agg(item_id,valor) filter(where item_id is not null) items
 from (select item_id,sum(monto) valor from taller_gastos g where empresa_id=$1 and ingreso_id=o.id
 and not exists(select 1 from taller_ingresos_tecnicos where ingreso_id=o.id and gasto_id=g.id) group by item_id) a) g
 cross join lateral (select jsonb_object_agg(ingreso_item_id,valor) inventario from (
 select s.ingreso_item_id,sum(-m.cantidad*m.costo_unitario) valor from taller_inventario_salidas_vigentes s
 join taller_inventario_movimientos m on m.empresa_id=s.empresa_id and m.id=s.movimiento_id
 where s.empresa_id=$1 and s.ingreso_id=o.id and s.ingreso_item_id is not null group by s.ingreso_item_id) a) s
 where o.empresa_id=$1 and o.id=any($2::uuid[])`,
      [empresa, ordenes.slice(i, i + 250).map((o) => o.id)],
    );
    for (const r of rows) mapa.set(r.id, r);
  }
  return mapa;
}
function detalle(o: any, c: any) {
  let costo = c.costo + (c.comision || 0),
    brecha = 0,
    incompleto = false,
    mano = 0;
  for (const item of o.items_factura || []) {
    const valor = Number(item.total || 0);
    if (item.tipo === 'mano_obra') {
      mano += valor;
      continue;
    }
    const compra = c.items?.[item.id],
      precio = compra ?? c.inventario?.[item.id];
    if (typeof precio !== 'number') {
      if (valor > 0) incompleto = true;
      continue;
    }
    if (compra == null) costo += precio;
    if (valor > 0) brecha += Math.max(0, precio / 0.8 - valor);
  }
  return { costo, brecha, mano, incompleto: incompleto || (mano > 0 && !c.asignados) };
}

export async function getClientesRumbo(req: Request, res: Response) {
  try {
    const id = req.empresa_id!,
      tz = await getTallerTimezone(id),
      hoy = bogotaToday(undefined, tz);
    const { start = mes(hoy).firstDay, end = hoy } = req.query;
    const valido = (s: unknown): s is string =>
      typeof s === 'string' &&
      /^\d{4}-\d\d-\d\d$/.test(s) &&
      Number.isFinite(Date.parse(s)) &&
      new Date(s).toISOString().slice(0, 10) === s;
    if (!valido(start) || !valido(end) || start > end) {
      res.status(400).json({ error: 'rango' });
      return;
    }
    const { ingresos } = await getIngresosEntregadosEnRango(
      id,
      req.query.all === '1' ? '1900-01-01' : start,
      end,
      'id,updated_at,items_factura,total_pagado,estado_pago,taller_vehiculos(taller_clientes(id,nombre_completo))',
      tz,
    );
    const map = await costos(id, ingresos);
    const clientes = new Map<
      string,
      {
        nombre: string;
        ventas: number;
        registrado: boolean;
        sinSeguimiento: boolean;
        cobros: number;
        ganancia: number;
        incompleto: boolean;
      }
    >();
    let sinCobro = 0;
    for (const o of ingresos) {
      const cliente = o.taller_vehiculos?.taller_clientes;
      if (!cliente) continue;
      const v = total(o.items_factura),
        d = detalle(o, map.get(o.id));
      const registrado = !!o.estado_pago || Number(o.total_pagado) > 0;
      if (!registrado) sinCobro++;
      const fila = clientes.get(cliente.id) ?? {
        nombre: cliente.nombre_completo,
        registrado: false,
        sinSeguimiento: false,
        ventas: 0,
        cobros: 0,
        ganancia: 0,
        incompleto: false,
      };
      fila.registrado ||= registrado;
      fila.sinSeguimiento ||= !registrado;
      fila.ventas += v;
      fila.cobros += Number(o.total_pagado || 0);
      fila.ganancia += v - d.costo;
      fila.incompleto ||= d.incompleto;
      clientes.set(cliente.id, fila);
    }
    const filas = [...clientes.values()]
      .filter((f) => f.ventas > 0)
      .map((f) => ({ ...f, margen: f.ganancia / f.ventas }));
    const top = (k: 'ventas' | 'cobros' | 'ganancia' | 'margen') =>
      filas
        .filter((f) => k === 'ventas' || (k === 'cobros' ? f.cobros > 0 : !f.incompleto))
        .sort((a, b) => b[k] - a[k] || a.nombre.localeCompare(b.nombre))
        .slice(0, 5)
        .map((f) => ({
          ...f,
          seguimientoParcial: f.registrado && f.sinSeguimiento,
          cobros: f.registrado ? f.cobros : null,
          ...(f.incompleto ? { ganancia: null, margen: null } : {}),
        }));
    res.json({
      ventas: top('ventas'),
      cobros: top('cobros'),
      ganancia: top('ganancia'),
      margen: top('margen'),
      sinCobro,
      sinCosto: filas.filter((f) => f.incompleto).length,
    });
  } catch (e) {
    console.error('[clientes rumbo]', e);
    res.status(500).json({ error: 'clientes' });
  }
}

async function indicadores(id: string, hoy: string) {
  const {
    rows: [r],
  } = await seguimientoDb().query(
    `select
 (select sum(saldo)::float8 from taller_cuentas_saldos where empresa_id=e.id and activa) saldo,
 (select sum(pendiente)::float8 from taller_caja_por_cobrar where empresa_id=e.id) cobros,
 (select sum(t.monto_comision)::float8 from taller_ingresos_tecnicos t join taller_ingresos i on i.id=t.ingreso_id where i.empresa_id=e.id and t.estado='pendiente' and i.estado='entregado') comisiones,
 (select sum(caja_total(items_factura))::float8 from taller_ingresos where empresa_id=e.id and estado='esperando_aprobacion') cotizaciones,
 (select count(distinct m.vehiculo_id)::int from taller_mv_proximos_mantenimientos m where m.empresa_id=e.id
 and (m.ultima_fecha at time zone e.timezone)::date+make_interval(months=>coalesce((e.config_crm_intervalos->m.categoria->>'meses')::int,(e.config_crm_intervalos->'general'->>'meses')::int,case when m.categoria in ('frenos','aire') then 12 else 6 end))<$2::date) vencidos
 from taller_empresas e where e.id=$1`,
    [id, hoy],
  );
  return r;
}

export async function getRumbo(req: Request, res: Response) {
  try {
    const id = req.empresa_id!,
      tz = await getTallerTimezone(id),
      hoy = bogotaToday(undefined, tz);
    const inicio = mes(hoy).firstDay,
      desde = restarDiasStr(mes(hoy, -3).firstDay, 98);
    const [{ ingresos, bitacoraMap }, { gastosVentana: g, plantillasActivas: p }, mostrador, r] =
      await Promise.all([
        getIngresosEntregadosEnRango(id, desde, hoy, 'id,updated_at,items_factura', tz),
        cargarGastos(id, desde, mes(hoy).lastDay),
        consultarVentasMostrador(id, desde, hoy),
        indicadores(id, hoy),
      ]);
    const ventas: Serie = {};
    const dia = (o: any) => bitacoraMap[o.id] ?? toBogotaDateStr(o.updated_at, tz);
    for (const o of ingresos) ventas[dia(o)] = (ventas[dia(o)] || 0) + total(o.items_factura);
    for (const v of mostrador) ventas[v.fecha] = (ventas[v.fecha] || 0) + Number(v.ingreso);
    for (const fila of [...g, ...p]) if (fila.created_at) fila.creado = toBogotaDateStr(fila.created_at, tz);
    const resultado = proyectar(hoy, ventas, g, p, r.saldo);
    const datosFaltantes: string[] = [];
    if (r.saldo === null) datosFaltantes.push('cuentas');
    if (!g.some((gasto) => gasto.fecha >= desde && gasto.fecha <= hoy)) datosFaltantes.push('gastos');
    if (!p.length) datosFaltantes.push('plantillas');
    const jugadas: { tipo: string; impacto: number; ruta: string; detalle?: string }[] = [];
    function agregar(tipo: string, impacto: number, ruta: string, detalle?: string) {
      if (impacto > 0) jugadas.push({ tipo, impacto, ruta, detalle });
    }
    agregar('cobrar', r.cobros, 'caja');
    const pendientes = { cobros: r.cobros || 0, comisiones: r.comisiones || 0 };
    if (resultado.estado === 'aprendiendo') {
      res.json({
        ...resultado,
        pendientes,
        datosFaltantes: [...datosFaltantes, 'historia'],
        jugadas,
        caja: null,
        meses: [],
        curvaMes: [],
        cierre: null,
        baseSimulador: null,
        diaEquilibrio: null,
        confianza: null,
      });
      return;
    }
    const b = resultado.baseSimulador;
    const recientes = ingresos.filter((o) => dia(o) >= b.inicio);
    const costosOrden = await costos(id, recientes);
    const tickets: number[] = [];
    let mano = 0,
      comision = 0,
      brecha = 0,
      faltaComision = false;
    for (const o of recientes) {
      const c = costosOrden.get(o.id),
        d = detalle(o, c);
      if (dia(o) >= inicio) brecha += d.brecha;
      if (dia(o) > b.fin) continue;
      if (d.mano > 0 && !c.asignados) faltaComision = true;
      mano += d.mano;
      comision += c.comision || 0;
      const v = total(o.items_factura);
      if (v > 0) tickets.push(v);
    }
    tickets.sort((a, b) => a - b);
    const n = tickets.length;
    const ticket = n ? (tickets[Math.floor(n / 2)] + tickets[Math.floor((n - 1) / 2)]) / 2 : 0;
    const tasa = mano && !faltaComision ? comision / mano : null;
    if (!ticket) datosFaltantes.push('historia');
    if (tasa === null) datosFaltantes.push('tecnicos');
    agregar('aprobar', r.cotizaciones * b.margen, '');
    agregar('volver', r.vencidos * 0.1 * ticket * b.margen, 'crm', String(r.vencidos));
    for (const v of mostrador)
      if (v.fecha >= inicio && v.ingreso > 0) brecha += Math.max(0, v.costo / 0.8 - v.ingreso);
    agregar('repuestos', brecha, 'reportes?tab=repuestos');
    const categorias = new Map<string, number[]>();
    for (const gasto of g) {
      if (gasto.fecha < mes(hoy, -3).firstDay || gasto.fecha > hoy) continue;
      const nombre = gasto.taller_categorias_gastos?.nombre;
      if (!nombre) continue;
      const par = categorias.get(nombre) || [0, 0];
      par[gasto.fecha >= inicio ? 1 : 0] += Number(gasto.monto);
      categorias.set(nombre, par);
    }
    for (const [nombre, [prev, actual]] of categorias)
      if (prev > 0 && actual > (prev / 3) * 1.2) agregar('revisar', actual - prev / 3, 'gastos', nombre);
    res.json({
      ...resultado,
      pendientes,
      datosFaltantes,
      jugadas: jugadas.sort((a, b) => b.impacto - a.impacto).slice(0, 3),
      baseSimulador: { ...b, tasa, ticket, mano },
    });
  } catch (e) {
    console.error('[rumbo]', e);
    res.status(500).json({ error: 'rumbo' });
  }
}
