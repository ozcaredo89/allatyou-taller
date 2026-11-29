/// <reference types="node" />
/// <reference path="../middlewares/auth.middleware.ts" />
import assert from 'node:assert/strict';
import type { Request, Response } from 'express';
import { parseOcrResult, validOcrImage } from '../services/ocr.adapter';
import { decodeVin } from '../services/vinDecoder.service';
import { createChatToken } from '../services/chatSession.service';

process.env.DATABASE_URL = 'postgres://test:test@localhost/test';
process.env.SUPABASE_URL = 'https://example.invalid';
process.env.SUPABASE_ANON_KEY = 'test';

async function run() {
  assert.equal(validOcrImage({ mimetype: 'image/jpeg', buffer: Buffer.from([0xFF, 0xD8, 0xFF, 0]) }), true);
  assert.equal(validOcrImage({ mimetype: 'image/png', buffer: Buffer.from('<svg>') }), false);
  assert.equal(parseOcrResult('mulkiya', '{"campos":{"vin":" 1HGCM82633A004352 ","dueño":"omitido"}}').campos.vin, '1HGCM82633A004352');
  assert.equal(parseOcrResult('mulkiya', '{"campos":{"vin":"1HGCM82633A004352"}}').campos.modelo, null);
  assert.equal(parseOcrResult('factura', '{"campos":{"proveedor":"Demo","total":186.5},"confianza":0.8}').campos.total, 186.5);
  assert.deepEqual(await decodeVin('1HGCM82633A004352', async () => { throw new Error('Timeout'); }), {});

  const { seguimientoDb } = await import('../config/seguimientoDb');
  const { confirmMulkiya, OCR_NOTICE_VERSION } = await import('./ocr.controller');
  const { token, hash } = createChatToken();
  const calls: unknown[][] = [];
  Object.defineProperty(seguimientoDb(), 'query', { value: async (sql: string, params: unknown[]) => {
    calls.push(params);
    if (sql.includes('token_hash')) {
      return { rows: params[0] === 'shop-a' && params[1] === hash ? [{ id: 'session-a', estado: 'bot' }] : [] };
    }
    assert.equal(params[0], 'shop-a');
    if (sql.includes('taller_vehiculos')) return { rows: [{ marca: 'Honda', linea: 'Accord', modelo_anio: 2003 }] };
    assert.equal((params[2] as { linea: string }).linea, 'Accord corregido');
    assert.equal((params[2] as { confirmado: boolean }).confirmado, true);
    return { rowCount: 1 };
  } });
  const request = (company: string) => ({ tenantId: company, body: { sesion_token: token,
    aviso_version: OCR_NOTICE_VERSION, campos: { vin: '1hgcm82633a004352', linea: 'Accord corregido' } } }) as unknown as Request;
  function testResponse() {
    return { code: 200, sendStatus(code: number) { this.code = code; }, json(data: unknown) { return data; } };
  }
  const own = testResponse();
  await confirmMulkiya(request('shop-a'), own as unknown as Response);
  assert.equal(own.code, 200);
  assert.equal(calls.length, 3);
  const other = testResponse();
  await confirmMulkiya(request('shop-b'), other as unknown as Response);
  assert.equal(other.code, 404);
  assert.equal(calls.length, 4);
}
void run().catch(error => { console.error(error); process.exitCode = 1; });
