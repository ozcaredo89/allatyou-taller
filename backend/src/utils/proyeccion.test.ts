/// <reference types="node" />
import { equal, ok, notEqual } from 'node:assert/strict';
import { caja90, ritmo, proyectar, reserva, equilibrio } from './proyeccion';
import { toBogotaDateStr } from './dateUtils';
import { calcularGastosPeriodoConProrrateo as calcular, listarDiasEnRango } from './gastosProrrateo';
const hoy = '2026-12-15';
const ventas = Object.fromEntries(
  listarDiasEnRango('2026-06-01', hoy).map((d) => [d, new Date(d).getUTCDay() ? 100 : 0]),
);
equal(ritmo(hoy, ventas, [])!.venta('2026-12-20'), 0);
equal(proyectar(hoy, { '2026-12-01': 30 }, [], [], null).estado, 'aprendiendo');
const curva = [-1, 1, -2, 0, 5].map((valor, i) => ({ fecha: String(i), valor }));
equal(equilibrio(curva), '3');
equal(equilibrio(curva.slice(0, 3)), null);
const gasto = { id: '1', monto: 300, descripcion: 'Arriendo', tipo: 'recurrente', fecha: '2026-11-10' };
equal(reserva(hoy, [gasto]), 100);
equal(reserva(hoy, [gasto, { ...gasto, fecha: hoy }]), 0);
const perdida = proyectar(hoy, ventas, [{ ...gasto, ingreso_id: 'a', monto: 20000 }], [], null);
ok(perdida.estado === 'listo' && perdida.baseSimulador.margen < 0 && perdida.faltan === null);
const p = {
  id: 'p',
  nombre: 'Local',
  frecuencia: 'mensual',
  fecha_inicio: '2026-12-01',
  calendario_pago: { dias: [10], mesPago: 1, inicioSemana: 0, inicioAnio: 1, anterior: false },
  monto_estimado: 300,
  activa: true,
};
const caja = caja90(hoy, 100, [p], () => 1);
equal(caja.curva[0].saldo, -200);
ok(caja.minimo.saldo < 0);
equal(caja90(hoy, 100, [{ ...p, ultimo_vencimiento: '2026-12-10' }], () => 1).curva[0].saldo, 100);
const fin = proyectar('2026-12-31', ventas, [], [p], null);
ok(fin.estado === 'listo' && fin.cierre.min === fin.cierre.max && fin.cierre.esperado === fin.utilidadReal);
equal(toBogotaDateStr('2026-12-31T21:00:00Z', 'Asia/Dubai'), '2027-01-01');
// El pago de noviembre cubre diciembre. La antigua selección de Finanzas lo perdía.
const pagado = { ...gasto, plantilla_id: 'p', periodo_desde: '2026-12-01', periodo_hasta: '2026-12-31' };
const importe = (g: any) => calcular([g], '2026-12-01', '2026-12-31', []).totalGastos;
equal(importe(pagado), 300);
notEqual(importe({ ...gasto, plantilla_id: 'p' }), importe(pagado));
