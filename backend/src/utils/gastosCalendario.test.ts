/// <reference types="node" />
import assert from 'node:assert/strict';
import { calendarioValido, cobertura, coberturaVigente, coberturasEnRango, opcionesVencimiento, proximoVencimiento, vencimientoAnterior } from './gastosCalendario';
import { calcularGastosPeriodoConProrrateo } from './gastosProrrateo';

const base = { dias: [1], mesPago: 1, inicioSemana: 1, inicioAnio: 1, anterior: false };

function verificar(frecuencia: string, fecha: string, desde: string, hasta: string, ajustes = {}) {
  const calendario = { ...base, ...ajustes };
  assert.ok(calendarioValido(frecuencia, calendario));
  const periodo = cobertura(frecuencia, calendario, fecha);
  assert.deepEqual([periodo.desde, periodo.hasta], [desde, hasta]);
}

verificar('diario', '2026-12-01', '2026-12-01', '2026-12-01', { dias: [] });
verificar('semanal', '2026-12-07', '2026-11-30', '2026-12-06', { anterior: true });
verificar('semanal', '2026-12-07', '2026-12-06', '2026-12-12', { inicioSemana: 0 });
verificar('mensual', '2024-03-05', '2024-02-01', '2024-02-29', { dias: [5], anterior: true });
verificar('anual', '2026-10-01', '2026-07-01', '2027-06-30', { mesPago: 10, inicioAnio: 7 });
verificar('quincenal', '2026-12-15', '2026-12-01', '2026-12-15', { dias: [15, 31], anterior: true });
verificar('quincenal', '2026-12-31', '2026-12-16', '2026-12-31', { dias: [15, 31], anterior: true });
verificar('quincenal', '2026-12-30', '2026-12-16', '2026-12-30', { dias: [15, 30], anterior: true });
verificar('quincenal', '2026-12-15', '2026-12-02', '2026-12-15', { dias: [1, 15], anterior: true });
assert.equal(calendarioValido('quincenal', { ...base, dias: [15, 15] }), false);
assert.equal(proximoVencimiento('quincenal', { ...base, dias: [15, 31] }, '2026-02-01', null, '2026-02-15')
  .toISOString().slice(0, 10), '2026-02-28');
assert.deepEqual(coberturasEnRango('mensual', { ...base, dias: [5], anterior: true }, '2024-02-01', '2024-02-29')
  .map(p => p.desde), ['2024-02-01']);

const resultado = calcularGastosPeriodoConProrrateo([{
  id: 'pago', fecha: '2024-03-05', descripcion: 'Arriendo', monto: 2900, tipo: 'recurrente',
  periodo_desde: '2024-02-01', periodo_hasta: '2024-02-29',
}], '2024-02-01', '2024-02-29');
assert.equal(resultado.gastosDetalle[0].monto, 2900);
assert.equal(resultado.gastosDetalle[0].dias_ciclo, 29);
const quincenal = { ...base, dias: [15, 30], anterior: true };
const vigencia = { inicio: '2026-12-01' };
const iso = (fecha: Date) => fecha.toISOString().slice(0, 10);

// El trigger devuelve NULL al borrar el único pago programado.
assert.equal(iso(proximoVencimiento('quincenal', quincenal, vigencia.inicio, null, '2026-12-15')), '2026-12-30');
assert.equal(iso(proximoVencimiento('quincenal', quincenal, vigencia.inicio, null, null)), '2026-12-15');

assert.deepEqual(opcionesVencimiento('quincenal', quincenal, '2026-12-18', vigencia), {
  anterior: { fecha: '2026-12-15', desde: '2026-12-01', hasta: '2026-12-15' },
  siguiente: { fecha: '2026-12-30', desde: '2026-12-16', hasta: '2026-12-30' },
});
assert.equal(opcionesVencimiento('quincenal', quincenal, '2026-12-01', vigencia).anterior, null);
assert.equal(opcionesVencimiento('quincenal', quincenal, '2026-12-15', vigencia).siguiente?.fecha, '2026-12-30');

const nuevo = { ...quincenal, dias: [15, 31] };
const corte = { ...vigencia, desde: '2026-12-31' };
assert.equal(coberturaVigente('quincenal', nuevo, '2026-12-15', corte), null);
const primera = coberturaVigente('quincenal', nuevo, '2026-12-31', corte);
assert.deepEqual([primera?.desde, primera?.hasta], ['2026-12-31', '2026-12-31']);
assert.equal(iso(proximoVencimiento('quincenal', nuevo, vigencia.inicio, null, '2026-12-30', corte.desde)), '2026-12-31');
assert.deepEqual(coberturasEnRango('quincenal', nuevo, '2026-12-01', '2026-12-31', vigencia.inicio, null, corte.desde)
  .map(p => [p.desde, p.hasta]), [['2026-12-31', '2026-12-31']]);

// Un vencimiento del calendario anterior puede haber cubierto un mes anterior.
const diario = { ...base, dias: [] };
assert.equal(iso(proximoVencimiento('diario', diario, '2026-12-01', '2027-01-05', null, '2027-01-01')), '2027-01-01');
assert.equal(iso(proximoVencimiento('diario', diario, '2026-12-01', '2027-01-05', '2027-01-01', '2027-01-01')), '2027-01-02');

const actual = { ...quincenal, anterior: false };
const pendiente = vencimientoAnterior('quincenal', actual, '2026-12-30', vigencia);
assert.deepEqual([pendiente?.fechaProgramada, pendiente?.desde, pendiente?.hasta], ['2026-12-15', '2026-12-16', '2026-12-30']);
const periodoActual = coberturaVigente('quincenal', actual, '2026-12-30', vigencia);
assert.deepEqual([periodoActual?.desde, periodoActual?.hasta], ['2026-12-31', '2027-01-15']);
console.log('Calendarios de gastos y prorrateo verificados.');

const mensual = { ...base, dias: [31] };
const plantillaIrregular = {
  id: 'irregular', nombre: 'Renta', monto_estimado: 3100, frecuencia: 'mensual',
  fecha_inicio: '2026-12-01', calendario_pago: mensual,
};
const corta = calcularGastosPeriodoConProrrateo([], '2026-12-27', '2027-01-31', [
  { ...plantillaIrregular, calendario_desde: '2026-12-27' },
]);
assert.deepEqual(corta.gastosDetalle.map(p => [p.fecha, p.monto]).sort(), [
  ['2026-12-27', 500], ['2027-01-01', 3100],
]);
const larga = { ...plantillaIrregular, fecha_inicio: '2027-01-01', calendario_desde: '2026-12-11' };
assert.equal(calcularGastosPeriodoConProrrateo([], '2026-12-11', '2027-01-31', [larga]).totalGastos, 5200);
const pagada = calcularGastosPeriodoConProrrateo([{
  id: 'real', fecha: '2027-01-31', descripcion: 'Renta pagada', monto: 3100, plantilla_id: larga.id,
  periodo_desde: '2026-12-11', periodo_hasta: '2027-01-31',
}], '2026-12-11', '2027-01-31', [larga]);
assert.equal(pagada.totalGastos, 3100);
