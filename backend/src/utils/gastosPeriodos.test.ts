/// <reference types="node" />
import { deepStrictEqual, throws } from 'node:assert/strict';
import { calcularPeriodoPago } from './gastosPeriodos';

deepStrictEqual(calcularPeriodoPago('diario', '2026-11-28'), {
  desde: '2026-11-28', hasta: '2026-11-28', periodo: 'el mismo día',
});
deepStrictEqual(calcularPeriodoPago('semanal', '2026-12-01'), {
  desde: '2026-11-30', hasta: '2026-12-06', periodo: 'la misma semana',
});
deepStrictEqual(calcularPeriodoPago('quincenal', '2024-02-01'), {
  desde: '2024-01-23', hasta: '2024-02-10', periodo: 'los días cercanos a este pago',
});
deepStrictEqual(calcularPeriodoPago('quincenal', '2024-02-15'), {
  desde: '2024-02-06', hasta: '2024-02-24', periodo: 'los días cercanos a este pago',
});
deepStrictEqual(calcularPeriodoPago('mensual', '2026-02-01'), {
  desde: '2026-02-01', hasta: '2026-02-28', periodo: 'el mismo mes',
});
deepStrictEqual(calcularPeriodoPago('anual', '2026-11-28'), {
  desde: '2026-01-01', hasta: '2026-12-31', periodo: 'el mismo año',
});
throws(() => calcularPeriodoPago('desconocida', '2026-11-28'), /Frecuencia/);
console.log('Períodos de gastos recurrentes verificados.');
