/// <reference types="node" />
/// <reference path="../middlewares/auth.middleware.ts" />
import assert from 'node:assert/strict';
import type { Request, Response } from 'express';
import { comprasCanAccess } from '../utils/comprasPermisos';

process.env.SUPABASE_URL = 'https://example.invalid';
process.env.SUPABASE_ANON_KEY = 'test';
process.env.JWT_SECRET = 'fixture-only';

async function run() {
  assert.equal(comprasCanAccess('GET', '/api/cuentas/opciones'), true);
  assert.equal(comprasCanAccess('GET', '/api/cuentas/saldos'), false);
  assert.equal(comprasCanAccess('GET', '/api/cuentas/por-cobrar'), false);
  assert.equal(comprasCanAccess('GET', '/api/movimientos'), false);
  assert.equal(comprasCanAccess('GET', '/api/gastos/?desde=2026-11-29'), true);
  assert.equal(comprasCanAccess('POST', '/api/gastos'), true);
  assert.equal(comprasCanAccess('PUT', '/api/gastos/expense'), false);
  assert.equal(comprasCanAccess('GET', '/api/ingresos/activos'), false);
  assert.equal(comprasCanAccess('POST', '/api/gastos/batch'), false);
  assert.equal(comprasCanAccess('POST', '/api/auth/equipo'), false);
  assert.equal(comprasCanAccess('GET', '/api/ai/admin/bandeja'), false);

  const { supabase } = await import('../config/supabase');
  const { createGasto, getGastos } = await import('./gastos.controller');
  const { requireRole } = await import('../middlewares/auth.middleware');
  let inserted = 0;
  const filters: string[][] = [];
  const existing = { id: 'own-expense', monto: 16 };
  let recordPresent = false;
  let simulateConflict = false;
  Object.defineProperty(supabase, 'from', { value: (table: string) => {
    if (table === 'taller_empresas_correos') {
      const membershipFilters: Record<string, unknown> = {};
      const membership = {
        select: () => membership,
        eq: (field: string, value: unknown) => { membershipFilters[field] = value; return membership; },
        maybeSingle: async () => ({ data: membershipFilters.empresa_id === 'shop-a' && membershipFilters.rol === 'admin' &&
          membershipFilters.email === 'admin@example.invalid' ? { id: 'admin-id' } : null, error: null }),
      };
      return membership;
    }
    assert.equal(table, 'taller_gastos');
    const current: string[] = [];
    filters.push(current);
    const chain = {
      select: () => chain,
      range: () => chain,
      order: () => chain,
      eq(field: string, value: string) { current.push(field + '=' + value); return chain; },
      insert(rows: Array<Record<string, unknown>>) {
        inserted++;
        assert.equal(rows[0].empresa_id, 'shop-a');
        assert.equal(rows[0].registrado_por, 'buyer-a');
        recordPresent = true;
        return chain;
      },
      async single() { return simulateConflict ? { data: null, error: { code: '23505' } } : { data: existing, error: null }; },
      async maybeSingle() {
        assert.ok(current.includes('empresa_id=shop-a'));
        assert.ok(current.includes('registrado_por=buyer-a'));
        return { data: recordPresent ? existing : null, error: null };
      },
      then(resolve: (value: object) => void) {
        assert.ok(current.includes('empresa_id=shop-a'));
        assert.ok(current.includes('registrado_por=buyer-a'));
        resolve({ data: [existing], count: 1, error: null });
      },
    };
    return chain;
  } });

  const req = { empresa_id: 'shop-a', user: { id: 'buyer-a', rol: 'compras' }, query: { prorratear: 'true' },
    body: { fecha: '2026-11-29', descripcion: 'Aceite', monto: 16, idempotency_key: '8f733482-35b4-43a3-8525-53611f58da49' } } as unknown as Request;
  function response() {
    return {
      code: 200, body: undefined as unknown,
      status(code: number) { this.code = code; return this; },
      sendStatus(code: number) { this.code = code; },
      json(data: unknown) { this.body = data; },
    };
  }

  const list = response();
  await getGastos(req, list as unknown as Response);
  assert.deepEqual(list.body, { gastos: [existing], total: 1, totalMonto: 16 });
  assert.equal(filters.length, 2);
  const mine = response();
  await getGastos({ ...req, user: { id: 'buyer-a', rol: 'admin' }, query: { mios: 'true' } } as unknown as Request, mine as unknown as Response);
  assert.deepEqual(mine.body, list.body);

  const first = response();
  await createGasto(req, first as unknown as Response);
  assert.equal(first.code, 201);
  const repeat = response();
  await createGasto(req, repeat as unknown as Response);
  assert.equal(repeat.code, 200);
  assert.deepEqual(repeat.body, existing);
  assert.equal(inserted, 1);
  recordPresent = false;
  simulateConflict = true;
  const raced = response();
  await createGasto(req, raced as unknown as Response);
  assert.equal(raced.code, 200);
  assert.deepEqual(raced.body, existing);
  const denied = response();
  await requireRole('admin')({ empresa_id: 'shop-a', user_email: 'tech@example.invalid', user: { id: 'tech-id', rol: 'tecnico' } } as unknown as Request,
    denied as unknown as Response, () => assert.fail('Technician must not gain admin access'));
  assert.equal(denied.code, 403);
  let legacyAllowed = false;
  await requireRole('admin')({ empresa_id: 'shop-a', user_email: 'admin@example.invalid' } as unknown as Request,
    response() as unknown as Response, () => { legacyAllowed = true; });
  assert.equal(legacyAllowed, true);
}
void run().catch(error => { console.error(error); process.exitCode = 1; });
