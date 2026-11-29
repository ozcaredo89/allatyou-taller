/// <reference types="node" />
/// <reference path="../middlewares/auth.middleware.ts" />
import assert from 'node:assert/strict';
import type { Request, Response } from 'express';

process.env.SUPABASE_URL = 'https://example.invalid';
process.env.SUPABASE_ANON_KEY = 'test';

async function run() {
  const { supabase } = await import('../config/supabase');
  const { putRegional } = await import('./regional.controller');
  const queried: string[] = [];
  const fakeQuery = (table: string) => {
    queried.push(table);
    const result = table === 'taller_empresas_correos' ? { email: 'admin@example.invalid' }
      : table === 'taller_empresas' ? { moneda: 'COP' }
      : table === 'taller_ingresos' ? [{ empresa_id: 'shop' }] : [];
    const chain = {
      select: () => chain,
      eq: () => chain,
      maybeSingle: async () => ({ data: result, error: null }),
      single: async () => ({ data: result, error: null }),
      limit: async () => ({ data: result, error: null }),
    };
    return chain;
  };
  Object.defineProperty(supabase, 'from', { value: fakeQuery });
  const req = { empresa_id: 'shop', user_email: 'admin@example.invalid',
    body: { timezone: 'Asia/Dubai', locale: 'en-AE', moneda: 'AED' } };
  let status = 200;
  const response = { status(code: number) { status = code; return this; }, json() {} };
  await putRegional(req as unknown as Request, response as unknown as Response);
  assert.equal(status, 409);
  assert.ok(queried.includes('taller_ingresos'));
}
void run().catch(error => { console.error(error); process.exitCode = 1; });
