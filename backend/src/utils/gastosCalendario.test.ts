/// <reference types="node" />
import assert from 'node:assert/strict';
import { calendarioValido, cobertura, coberturasEnRango, proximoVencimiento } from './gastosCalendario';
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
console.log('Calendarios de gastos y prorrateo verificados.');
