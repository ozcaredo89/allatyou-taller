import {
  calcularGastosPeriodoConProrrateo as gastosPeriodo,
  clasificarGastoProrrateo,
  obtenerClaveFlujoFijo,
  limitesMesCalendario,
  listarDiasEnRango,
  obtenerLunesSemanaStr,
  restarDiasStr,
} from './gastosProrrateo';
import { calcularProximaFecha } from './gastosCalendario';

export type Serie = Record<string, number>;
const suma = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
export function mes(fecha: string, offset = 0) {
  const d = new Date(fecha);
  d.setUTCMonth(d.getUTCMonth() + offset, 1);
  return limitesMesCalendario(d.toISOString().slice(0, 10));
}

export function ritmo(hoy: string, ventas: Serie, gastos: any[]) {
  const lunes = obtenerLunesSemanaStr(hoy);
  const inicio = restarDiasStr(lunes, 91);
  const fin = restarDiasStr(lunes, 1);
  const primero = Object.keys(ventas)
    .filter((d) => ventas[d] > 0)
    .sort()[0];
  if (!primero || primero > restarDiasStr(lunes, 56)) return null;
  const dias = listarDiasEnRango(inicio, fin);
  const serie = dias.map((d) => ventas[d] || 0);
  const total = suma(serie);
  if (!total) return null;
  const prev = suma(serie.slice(7, 63)) / 8;
  const reciente = suma(serie.slice(63)) / 4;
  const ajuste = prev ? Math.min(0.15, Math.max(-0.15, (reciente / prev - 1) / 2)) : reciente ? 0.15 : 0;
  const semana = serie
    .slice(0, 7)
    .map(
      (_, i) => (suma(Array.from({ length: 13 }, (_, j) => serie[i + j * 7] * (j + 1))) / 91) * (1 + ajuste),
    );
  const directos = gastosPeriodo(gastos, inicio, fin, []).totalGastosDirectos;
  return {
    margen: 1 - directos / total,
    total,
    directos,
    inicio,
    fin,
    ajuste,
    venta: (fecha: string) => semana[(new Date(fecha).getUTCDay() + 6) % 7],
  };
}

export function reserva(hoy: string, gastos: any[]) {
  const inicio = mes(hoy).firstDay,
    desde = mes(hoy, -3).firstDay;
  const pagos = new Set<string>(),
    flujos: Serie = {};
  for (const g of gastos) {
    if (g.plantilla_id || g.fecha < desde || g.fecha > hoy) continue;
    const { esFijo, diasCiclo } = clasificarGastoProrrateo(g);
    if (!esFijo) continue;
    const k = obtenerClaveFlujoFijo(g, diasCiclo);
    if (g.fecha >= inicio) pagos.add(k);
    else flujos[k] = (flujos[k] || 0) + Number(g.monto);
  }
  return suma(
    Object.keys(flujos)
      .filter((k) => !pagos.has(k))
      .map((k) => flujos[k] / 3),
  );
}

export function equilibrio(curva: { fecha: string; valor: number }[]) {
  let dia: string | null = null;
  for (const p of curva) {
    if (p.valor < 0) dia = null;
    else dia ??= p.fecha;
  }
  return dia;
}

export function caja90(hoy: string, inicial: number, plantillas: any[], neto: (d: string) => number) {
  const fin = restarDiasStr(hoy, -90);
  const pagos: Record<string, { nombre: string; monto: number }[]> = {};
  for (const plantilla of plantillas) {
    if (plantilla.frecuencia === 'diario') continue; // ya incluido en directos
    const p = { ...plantilla };
    let anterior = '';
    for (;;) {
      const fecha = calcularProximaFecha(p)?.toISOString().slice(0, 10);
      if (!fecha || fecha <= anterior || fecha > fin || (p.fecha_fin && fecha > p.fecha_fin)) break;
      const dia = fecha < hoy ? hoy : fecha;
      (pagos[dia] ??= []).push({ nombre: p.nombre, monto: Number(p.monto_estimado) });
      anterior = fecha;
      p.ultimo_registro = p.ultimo_vencimiento = p.ultimo_vencimiento_calendario = fecha;
    }
  }
  let saldo = inicial;
  const curva = listarDiasEnRango(hoy, fin).map((fecha) => {
    const salidas = pagos[fecha] || [];
    saldo += (fecha === hoy ? 0 : neto(fecha)) - suma(salidas.map((p) => p.monto));
    return { fecha, saldo, pagos: salidas };
  });
  const minimo = curva.reduce((a, b) => (a.saldo <= b.saldo ? a : b));
  return { inicial, curva, minimo };
}

export function proyectar(
  hoy: string,
  ventas: Serie,
  gastos: any[],
  plantillas: any[],
  saldo: number | null,
) {
  const { firstDay, lastDay } = mes(hoy);
  const actual = gastosPeriodo(gastos, firstDay, hoy, plantillas);
  const utilidadReal = suma(actual.diasRango.map((d) => ventas[d] || 0)) - actual.totalGastos;
  const modelo = ritmo(hoy, ventas, gastos);
  const base = { hoy, utilidadReal };
  if (!modelo) return { ...base, estado: 'aprendiendo' as const };
  const { margen, venta, ...historia } = modelo;
  // Repetir al inicio de cada mes sin usar pagos ni altas posteriores al corte.
  const meses = [-3, -2, -1].map((offset) => {
    const { firstDay: a, lastDay: b } = mes(hoy, offset);
    const corte = restarDiasStr(a, 1);
    const conocidos = gastos.filter((g) => g.fecha <= corte && (!g.creado || g.creado <= corte));
    const vigentes = plantillas.filter((p) => (p.creado || p.fecha_inicio) <= corte);
    const m = ritmo(a, ventas, conocidos);
    const real = gastosPeriodo(gastos, a, b, plantillas);
    const valor = suma(real.diasRango.map((d) => ventas[d] || 0)) - real.totalGastos;
    const esperado = m
      ? suma(real.diasRango.map((d) => m.venta(d) * m.margen)) -
        gastosPeriodo(conocidos, a, b, vigentes).totalGastosFijosProrrateados -
        reserva(a, conocidos)
      : null;
    return {
      fecha: a,
      valor,
      esperado,
      error:
        esperado === null
          ? null
          : valor === 0
            ? esperado === 0
              ? 0
              : 1
            : Math.abs((esperado - valor) / valor),
    };
  });
  const errores = meses.flatMap((m) => (m.error === null ? [] : [m.error]));
  const error = errores.length ? suma(errores) / errores.length : null;
  const banda = Math.max(0.1, error ?? 0);
  const estimados = reserva(hoy, gastos);
  const fijos = gastosPeriodo(gastos, firstDay, lastDay, plantillas).totalGastosFijosProrrateados + estimados;
  let valor = -fijos;
  const curvaMes = listarDiasEnRango(firstDay, lastDay).map((fecha) => {
    const real = fecha <= hoy;
    const ingreso = real ? ventas[fecha] || 0 : venta(fecha);
    valor += real ? ingreso - actual.gastosPorDiaMap[fecha].directos : ingreso * margen;
    return { fecha, real, valor, ingreso };
  });
  const futuros = curvaMes.filter((p) => !p.real);
  const amplitud = futuros.length ? Math.abs(valor) * banda : 0;
  const cierre = { min: valor - amplitud, esperado: valor, max: valor + amplitud };
  return {
    ...base,
    estado: 'listo' as const,
    confianza: error === null || error > 0.25 || errores.length < 3 ? 'baja' : 'media',
    error,
    banda,
    meses,
    cierre,
    curvaMes,
    diaEquilibrio: equilibrio(curvaMes),
    faltan: valor < 0 && margen > 0 ? -valor / margen : null,
    caja: saldo === null ? null : caja90(hoy, saldo, plantillas, (d) => venta(d) * margen),
    baseSimulador: { fijos, estimados, margen, ...historia },
  };
}
