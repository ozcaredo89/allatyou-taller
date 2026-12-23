import assert from 'node:assert/strict';

process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'https://test.supabase.co';
process.env.SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || 'test-anon-key';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const {
  buildReportesCacheKey,
  calcularPromedioDiarioDesdeResumen,
  clearFinanzasCacheForTests,
  getFinanzasReportCache,
  getPromedioHistoricoCache,
  hashPartes,
  setFinanzasReportCache,
  setPromedioHistoricoCache,
} = require('./finanzas') as typeof import('./finanzas');

clearFinanzasCacheForTests();

// 1. Caché de reporte financiero por rango + huella
const keyMes = buildReportesCacheKey('empresa-1', '2026-12-01', '2026-12-31', '2026-12-23');
const hash1 = hashPartes(['America/Bogota', '10:2026-12-23', '5:2026-12-23']);
const payload1 = { kpis: { totalPeriodo: 1500000 } };

setFinanzasReportCache(keyMes, hash1, payload1);
assert.deepEqual(getFinanzasReportCache(keyMes, hash1), payload1);

// Cambio en datos (hash distinto) invalida el hit
const hash2 = hashPartes(['America/Bogota', '11:2026-12-23', '5:2026-12-23']);
assert.equal(getFinanzasReportCache(keyMes, hash2), null);

// Cambio de día (medianoche Bogotá) usa otra clave
const keyDiaSiguiente = buildReportesCacheKey('empresa-1', '2026-12-01', '2026-12-31', '2026-12-24');
assert.equal(getFinanzasReportCache(keyDiaSiguiente, hash1), null);

// Aislamiento multi-tenant
const keyOtraEmpresa = buildReportesCacheKey('empresa-2', '2026-12-01', '2026-12-31', '2026-12-23');
assert.equal(getFinanzasReportCache(keyOtraEmpresa, hash1), null);

// 2. Caché de promedio histórico reutilizable entre filtros
setPromedioHistoricoCache('empresa-1', hash1, 420000);
assert.equal(getPromedioHistoricoCache('empresa-1', hash1), 420000);
assert.equal(getPromedioHistoricoCache('empresa-1', hash2), null);
assert.equal(getPromedioHistoricoCache('empresa-2', hash1), null);

// 3. Promedio diario histórico combinando órdenes y mostrador sin duplicar días
const promedio = calcularPromedioDiarioDesdeResumen(
  [
    { dia: '2026-12-20', total_dia: 300000 },
    { dia: '2026-12-21', total_dia: 500000 },
    { dia: '2026-12-22', total_dia: 0 },
  ],
  [
    { fecha: '2026-12-21', ingreso: '100000' }, // mismo día que orden: no debe sumar día extra
    { fecha: '2026-12-23', ingreso: '300000' }, // día nuevo
    { fecha: '2026-12-24', ingreso: '0' },
  ],
);
// Total = 300k + 500k + 100k + 300k = 1.200.000; días únicos = {20, 21, 23} -> 3 días = 400.000
assert.equal(promedio, 400000);
assert.equal(calcularPromedioDiarioDesdeResumen([], []), 0);

// 4. La caché vence a los 10 minutos aunque la huella no cambie; leerla no la renueva
const ahoraReal = Date.now;
const inicio = ahoraReal();
try {
  Date.now = () => inicio;
  setFinanzasReportCache(keyMes, hash1, payload1);
  setPromedioHistoricoCache('empresa-1', hash1, 420000);
  Date.now = () => inicio + 9 * 60_000;
  assert.deepEqual(getFinanzasReportCache(keyMes, hash1), payload1);
  assert.equal(getPromedioHistoricoCache('empresa-1', hash1), 420000);
  Date.now = () => inicio + 10 * 60_000;
  assert.equal(getFinanzasReportCache(keyMes, hash1), null);
  assert.equal(getPromedioHistoricoCache('empresa-1', hash1), null);
} finally {
  Date.now = ahoraReal;
}

console.log('finanzas.test.ts OK');
