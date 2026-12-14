/// <reference path="../src/middlewares/auth.middleware.ts" />
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { Request, Response } from 'express';
import { Client } from 'pg';

async function main() {
  const url = process.env.TEST_DATABASE_URL;
  const destino = url && new URL(url);
  if (!destino || !['localhost', '127.0.0.1', '[::1]'].includes(destino.hostname) ||
      !/^\/[a-z0-9_]+_test$/.test(destino.pathname)) {
    throw new Error('TEST_DATABASE_URL debe apuntar a localhost y a una base con sufijo _test.');
  }
  process.env.DATABASE_URL = url;
  process.env.SUPABASE_URL = 'http://localhost:1';
  process.env.SUPABASE_ANON_KEY = 'test';
  const { seguimientoDb } = await import('../src/config/seguimientoDb');
  const { supabase } = await import('../src/config/supabase');
  const chat = await import('../src/controllers/chatSession.controller');
  Object.defineProperty(supabase, 'from', { value: () => ({
    select: () => ({ eq: () => ({ single: async () => ({ data: { timezone: 'America/Bogota' } }) }) }),
  }) });
  const db = new Client({ connectionString: url });
  await db.connect();
  Object.defineProperty(seguimientoDb(), 'query', { value: db.query.bind(db) });

  async function invoke(handler: (req: Request, res: Response) => Promise<void>, request: object) {
    const response = {
      code: 200, payload: undefined as unknown,
      status(code: number) { this.code = code; return this; },
      sendStatus(code: number) { this.code = code; return this; },
      json(payload: unknown) { this.payload = payload; return this; },
    };
    await handler(request as Request, response as unknown as Response);
    return response;
  }

  const one = async (sql: string, params: unknown[] = []) => (await db.query(sql, params)).rows[0];
  try {
    await db.query('BEGIN');
    const { ocupada } = await one("SELECT to_regclass('public.taller_empresas') IS NOT NULL AS ocupada");
    if (ocupada) throw new Error('Usa una base desechable vacía.');
    await db.query(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon; END IF;
        IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated; END IF;
      END $$;
      CREATE TABLE taller_empresas (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), locale text);
      CREATE TABLE taller_empresas_correos (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), empresa_id uuid, email text);
      CREATE TABLE taller_clientes (id uuid PRIMARY KEY, empresa_id uuid, nombre_completo text);
      CREATE TABLE taller_vehiculos (id uuid PRIMARY KEY, empresa_id uuid, placa text);
    `);
    const migrar = async (archivo: string) => db.query(await readFile(path.join(__dirname, '../migrations', archivo), 'utf8'));
    await migrar('20261129_chat_persistente_asesor.sql');
    await db.query('ALTER TABLE taller_chat_sesiones ADD COLUMN ingreso_id uuid');
    const empresa = (await one("INSERT INTO taller_empresas (locale) VALUES ('es-CO') RETURNING id")).id;
    const otra = (await one("INSERT INTO taller_empresas (locale) VALUES ('en-AE') RETURNING id")).id;
    const member = async (tenant: string, email: string) => (await one(
      'INSERT INTO taller_empresas_correos (empresa_id, email) VALUES ($1, $2) RETURNING id', [tenant, email])).id;
    const asesor = await member(empresa, 'asesor@example.test');
    const otroAsesor = await member(empresa, 'segundo@example.test');
    const ajeno = await member(otra, 'advisor@example.test');
    const seed = async (tenant: string, state: string, days: number) => {
      const { id, token_hash } = await one(`
        INSERT INTO taller_chat_sesiones (empresa_id, token_hash, estado, expira_en, escalado_en)
        VALUES ($1, md5(gen_random_uuid()::text), $2, now() + $3 * interval '1 day',
          CASE WHEN $2 = 'escalado' THEN now() END)
        RETURNING id, token_hash`, [tenant, state, days]);
      await db.query("INSERT INTO taller_chat_mensajes (empresa_id, sesion_id, autor, contenido) VALUES ($1, $2, 'cliente', 'Consulta')", [tenant, id]);
      return { id, token_hash };
    };
    const vencidaEscalada = (await seed(empresa, 'escalado', -2)).id;
    await migrar('20261202_tomar_conversacion.sql');
    await migrar('20261202_tomar_conversacion.sql');
    const taken = await chat.openChatSession(empresa);
    const id = taken.session.id;
    const leer = (tenant: string, session: string) =>
      one('SELECT *, expira_en >= now() + interval \'7 days\' AS renovada FROM taller_chat_sesiones WHERE empresa_id = $1 AND id = $2', [tenant, session]);
    const message = (session: string, author: 'cliente' | 'bot') => chat.writeChatMessage(empresa, session, author, 'Mensaje');
    const take = (session: string, tenant: string, userId: string, rol = 'admin') =>
      invoke(chat.takeChat, { empresa_id: tenant, params: { id: session }, user: { id: userId, rol } });
    await db.query("UPDATE taller_chat_sesiones SET expira_en = now() + interval '1 day' WHERE empresa_id = $1 AND id = $2", [empresa, id]);
    assert.equal(await message(id, 'bot'), true);
    assert.equal((await leer(empresa, id)).renovada, false);
    assert.equal(await message(id, 'cliente'), true);
    assert.equal((await leer(empresa, id)).renovada, true);
    assert.equal((await take(id, empresa, asesor, 'compras')).code, 403);
    assert.equal((await take(id, otra, ajeno)).code, 404);
    assert.equal((await take(id, empresa, ajeno)).code, 404);
    assert.equal((await leer(empresa, id)).estado, 'bot');
    assert.deepEqual((await take(id, empresa, asesor, 'tecnico')).payload,
      { estado: 'humano', tomado_por: asesor, asesor_email: 'asesor@example.test' });
    assert.equal(await message(id, 'bot'), false);
    assert.equal((await take(id, empresa, otroAsesor)).code, 200);
    const mensajes = await chat.getChatMessages(empresa, id);
    assert.equal(mensajes.filter(m => m.autor === 'asesor').length, 1);
    assert.equal(mensajes.find(m => m.autor === 'asesor').contenido, 'Un asesor se unió a la conversación.');
    assert.equal((await leer(empresa, id)).origen_escalamiento, 'asesor');
    assert.equal((await leer(empresa, id)).primera_respuesta_humana_en, null);
    const callback = (tenantId: string, whatsapp: string) => invoke(chat.escalateChat, {
      tenantId, params: { token: taken.token }, body: { whatsapp },
    });
    assert.equal((await callback(otra, '+573000001234')).code, 404);
    assert.equal((await callback(empresa, '123')).code, 400);
    assert.deepEqual((await callback(empresa, '+573000001234')).payload, { estado: 'humano' });
    await chat.saveChatContact(empresa, taken.token, { nombre: 'Cliente' }, {});
    assert.deepEqual((await leer(empresa, id)).contacto, { whatsapp_asesor: '+573000001234', nombre: 'Cliente' });
    await db.query("UPDATE taller_chat_sesiones SET expira_en = now() + interval '1 day' WHERE empresa_id = $1 AND id = $2", [empresa, id]);
    assert.equal((await invoke(chat.sendHumanChat, { tenantId: empresa, params: { token: taken.token }, body: { contenido: 'Sigo aquí' } })).code, 202);
    assert.equal((await leer(empresa, id)).renovada, true);

    const respondida = (await seed(empresa, 'bot', 1)).id;
    const responder = (id: string) => invoke(chat.answerChat, {
      empresa_id: empresa, params: { id }, user: { id: otroAsesor, rol: 'admin' }, body: { contenido: 'Te ayudo' },
    });
    assert.equal((await responder(respondida)).code, 404);
    assert.equal(await chat.markChatEscalated(empresa, respondida), 'escalado');
    assert.equal((await responder(respondida)).code, 201);
    assert.equal((await leer(empresa, respondida)).tomado_por, otroAsesor);
    assert.equal((await leer(empresa, respondida)).renovada, true);
    assert.equal((await responder(vencidaEscalada)).code, 404);
    assert.equal((await take(vencidaEscalada, empresa, asesor)).code, 404);
    assert.equal((await leer(empresa, vencidaEscalada)).origen_escalamiento, 'cliente');
    const en = (await seed(otra, 'bot', 1)).id;
    assert.equal((await take(en, otra, ajeno)).code, 200);
    assert.equal((await chat.getChatMessages(otra, en)).find(m => m.autor === 'asesor').contenido, 'An advisor joined the conversation.');

    const vencidaBot = (await seed(empresa, 'bot', -1)).id;
    const viejaBot = (await seed(empresa, 'bot', -31)).id;
    const viejaEscalada = (await seed(empresa, 'escalado', -31)).id;
    await db.query("UPDATE taller_chat_sesiones SET origen_escalamiento = 'cliente' WHERE empresa_id = $1 AND id = $2", [empresa, viejaEscalada]);
    const viejaAjena = (await seed(otra, 'bot', -31)).id;
    const cerrada = (await seed(empresa, 'cerrado', 1)).id;
    assert.equal((await take(cerrada, empresa, asesor)).code, 404);
    const listar = async (query: object) => {
      const result = await invoke(chat.listChats, { empresa_id: empresa, query });
      assert.equal(result.code, 200);
      return result.payload as { id: string; vencida: boolean }[];
    };
    const lista = await listar({});
    assert.ok(!lista.some(x => x.id === vencidaBot || x.id === en));
    assert.equal(lista.find(x => x.id === vencidaEscalada)?.vencida, true);
    assert.deepEqual(new Set((await listar({ vencidas: 'true' })).map(x => x.id)), new Set([vencidaBot, vencidaEscalada]));

    const resumir = () => invoke(chat.summarizeChats, { empresa_id: empresa });
    const resumen = await resumir();
    assert.equal(resumen.code, 200);
    assert.deepEqual(resumen.payload, {
      pendientes: 3, sin_escalar_hoy: 0, respondidas_hoy: 1, tiempo_promedio_respuesta_seg: 0,
      peor_tiempo_respuesta_seg: 0, tomadas_por_asesor_hoy: 1, escaladas_por_cliente_hoy: 3, perdidas_30d: 1,
    });
    assert.equal((await leer(empresa, viejaBot)).estado, 'cerrado');
    assert.equal((await chat.getChatMessages(empresa, viejaBot)).length, 1);
    assert.equal((await leer(empresa, viejaEscalada)).estado, 'escalado');
    assert.equal((await leer(otra, viejaAjena)).estado, 'bot');
    const nuevaVieja = (await seed(empresa, 'bot', -31)).id;
    assert.equal((await resumir()).code, 200);
    assert.equal((await leer(empresa, nuevaVieja)).estado, 'bot');
    await db.query("UPDATE taller_chat_limpieza SET ejecutada_en = now() - interval '1 hour' WHERE empresa_id = $1", [empresa]);
    assert.equal((await resumir()).code, 200);
    assert.equal((await leer(empresa, nuevaVieja)).estado, 'cerrado');
    console.log('Toma, vencimiento móvil, bandeja, métricas y limpieza verificados en PostgreSQL.');
  } finally {
    await db.query('ROLLBACK');
    await db.end();
    await seguimientoDb().end();
  }
}
void main().catch(error => { console.error(error); process.exitCode = 1; });
