/// <reference types="node" />
/// <reference path="../middlewares/auth.middleware.ts" />
import assert from 'node:assert/strict';
import type { Request, Response } from 'express';
import { createChatToken, hashChatToken } from '../services/chatSession.service';

process.env.DATABASE_URL = 'postgres://test:test@localhost/test';

async function run() {
  const { seguimientoDb } = await import('../config/seguimientoDb');
  const { pollChat, writeChatMessage, answerChat } = await import('./chatSession.controller');
  const token = createChatToken();
  assert.match(token.token, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(hashChatToken(token.token), token.hash);
  assert.equal(hashChatToken('invalid'), null);
  assert.notEqual(createChatToken().token, token.token);

  const owner = 'shop-a';
  const sessionId = '513d51b4-e58d-4efa-94db-0fd75651cf11';
  const questions: string[] = [];
  let expired = false;
  let state = 'escalado';
  const messages = [{ id: 'm1', autor: 'cliente', contenido: 'Necesito ayuda', created_at: '2026-11-29T23:00:00Z' }];
  Object.defineProperty(seguimientoDb(), 'query', { value: async (sql: string, params: unknown[]) => {
    questions.push(sql);
    if (sql.includes('token_hash')) {
      assert.match(sql, /expira_en > now\(\)/);
      return { rows: !expired && params[0] === owner && params[1] === token.hash ? [{ id: sessionId, estado: state }] : [] };
    }
    if (sql.includes('INSERT INTO taller_chat_mensajes')) {
      return { rowCount: params[2] === 'bot' && state !== 'bot' ? 0 : 1 };
    }
    if (sql.includes('taller_chat_responder')) {
      assert.equal(params[0], owner);
      assert.equal(params[1], sessionId);
      state = 'humano';
      return { rows: [{ id: 'm2', autor: 'asesor', contenido: params[2], created_at: '2026-11-29T23:01:00Z' }] };
    }
    assert.equal(params[0], owner);
    assert.equal(params[1], sessionId);
    return { rows: messages };
  } });

  function response() {
    return {
      code: 200, payload: undefined as unknown,
      set() { return this; },
      status(code: number) { this.code = code; return this; },
      sendStatus(code: number) { this.code = code; return this; },
      json(value: unknown) { this.payload = value; return this; },
    };
  }

  const request = (company: string) => ({ tenantId: company, params: { token: token.token }, query: {} }) as unknown as Request;
  const valid = response();
  await pollChat(request(owner), valid as unknown as Response);
  assert.deepEqual(valid.payload, { estado: 'escalado', mensajes: messages });
  assert.equal(questions.length, 2);
  assert.ok(questions.every(sql => !sql.includes('presupuesto') && !sql.includes('config_ai')));

  const wrong = response();
  await pollChat(request('shop-b'), wrong as unknown as Response);
  assert.equal(wrong.code, 404);
  expired = true;
  const late = response();
  await pollChat(request(owner), late as unknown as Response);
  assert.equal(late.code, 404);
  assert.deepEqual(late.payload, wrong.payload);

  assert.equal(await writeChatMessage(owner, sessionId, 'bot', 'Respuesta automática'), false);
  const answer = response();
  await answerChat({ empresa_id: owner, params: { id: sessionId }, body: { contenido: 'Te ayudo' } } as unknown as Request, answer as unknown as Response);
  assert.equal(answer.code, 201);
  assert.equal((answer.payload as { autor: string }).autor, 'asesor');
}
void run().catch(error => { console.error(error); process.exitCode = 1; });
