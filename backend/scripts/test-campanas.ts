/// <reference path="../src/middlewares/auth.middleware.ts" />
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { GoogleGenerativeAI } from '@google/generative-ai';
import type { Request, Response } from 'express';
import { Client } from 'pg';

async function main() {
  const url = process.env.TEST_DATABASE_URL;
  const destino = url && new URL(url);
  if (!destino || !['localhost', '127.0.0.1', '[::1]'].includes(destino.hostname) ||
    !/^\/[a-z0-9_]+_test$/.test(destino.pathname)) throw new Error('Usa un PostgreSQL local y desechable con sufijo _test.');
  process.env.DATABASE_URL = url;
  process.env.SUPABASE_URL = 'http://localhost:1';
  process.env.SUPABASE_ANON_KEY = 'test';
  process.env.JWT_SECRET = 'test';
  process.env.GEMINI_API_KEY = 'test';
  const { seguimientoDb } = await import('../src/config/seguimientoDb');
  const { supabase } = await import('../src/config/supabase');
  const { requireRole } = await import('../src/middlewares/auth.middleware');
  const campanas = await import('../src/controllers/campanas.controller');
  const db = new Client({ connectionString: url });
  await db.connect();
  const pool = seguimientoDb();
  Object.defineProperty(pool, 'query', { value: db.query.bind(db) });
  Object.defineProperty(pool, 'connect', { value: async () => ({
    release() {},
    query(sql: string, args?: unknown[]) {
      const statement = { BEGIN: 'SAVEPOINT endpoint', COMMIT: 'RELEASE SAVEPOINT endpoint', ROLLBACK: 'ROLLBACK TO SAVEPOINT endpoint' }[sql];
      return db.query(statement ?? sql, args);
    },
  }) });

  let presupuestoAgotado = true;
  let tenantTimezone = 'Asia/Dubai';
  Object.defineProperty(supabase, 'from', { value: (table: string) => {
    const query = {
      select() { return query; },
      eq() { return query; },
      single: async () => ({ data: { timezone: tenantTimezone } }),
      then(resolve: (value: object) => unknown) {
        assert.ok(['taller_ai_uso_global', 'taller_ai_uso_diario'].includes(table));
        return Promise.resolve(resolve({ data: [{ costo_estimado_usd: presupuestoAgotado ? 999 : 0 }] }));
      },
    };
    return query;
  } });
  let cobros = 0;
  Object.defineProperty(supabase, 'rpc', { value: async (name: string) => {
    assert.equal(name, 'acumular_costo_diario');
    cobros++;
    return {};
  } });
  const prompts: string[] = [];
  Object.defineProperty(GoogleGenerativeAI.prototype, 'getGenerativeModel', { value: () => ({
    async generateContent(input: string) {
      prompts.push(input);
      return { response: { text: () => JSON.stringify({
        mensaje: 'Hi {nombre}, your 2024 {vehiculo} is due — visit {taller} for {oferta}.',
        copy_redes: 'Audi owners: {taller} has {oferta} this month 🔧 #Audi',
      }) } };
    },
  }) });

  function response() {
    return {
      code: 200, body: undefined as any,
      status(code: number) { this.code = code; return this; },
      sendStatus(code: number) { this.code = code; return this; },
      json(body: unknown) { this.body = body; return this; },
    };
  }
  async function invoke(handler: (req: Request, res: Response) => Promise<void>, request: object) {
    const res = response();
    await handler(request as Request, res as unknown as Response);
    return res;
  }
  const one = async (sql: string, args: unknown[] = []) => (await db.query(sql, args)).rows[0];

  try {
    await db.query('BEGIN');
    assert.equal((await one("SELECT to_regclass('public.taller_empresas') AS existente")).existente, null);
    await db.query(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon; END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated; END IF;
      END $$;
      CREATE TABLE taller_empresas (id uuid PRIMARY KEY, nombre text, slug text, locale text, moneda text, timezone text, config_ai jsonb);
      CREATE TABLE taller_empresas_correos (id uuid PRIMARY KEY, empresa_id uuid, email text);
      CREATE TABLE taller_clientes (id uuid PRIMARY KEY, empresa_id uuid, nombre_completo text, telefono text, no_contactar boolean, acepta_whatsapp boolean DEFAULT true);
      CREATE TABLE taller_vehiculos (id uuid PRIMARY KEY, empresa_id uuid, cliente_id uuid, marca text, linea text, modelo_anio int, placa text);
      CREATE TABLE taller_ingresos (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), empresa_id uuid, vehiculo_id uuid,
        fecha_ingreso timestamptz, motivo_visita text, items_factura jsonb, estado text);
    `);
    const migracion = await readFile('migrations/20261203_campanas_segmento.sql', 'utf8');
    await db.query(migracion);
    await db.query(migracion);
    const regenerar = await readFile('migrations/20261203_campanas_segmento_regenerar.sql', 'utf8');
    await db.query(regenerar);
    await db.query(regenerar);
    const empresa = randomUUID(), otra = randomUUID(), admin = randomUUID();
    await db.query(
      "INSERT INTO taller_empresas VALUES ($1, 'Demo Garage', 'demo', 'en-AE', 'AED', 'Asia/Dubai', '{}'), ($2, 'Taller ajeno', 'otro','es-CO','COP','America/Bogota','{}')",
      [empresa, otra]);
    await db.query("INSERT INTO taller_empresas_correos VALUES ($1, $2, 'admin@example.test')", [admin, empresa]);
    const telefono = '+971500001234';
    const crear = async (tenant: string, options: { marca?: string; fecha?: string; noContactar?: boolean; aceptaWhatsApp?: boolean; telefono?: string | null; servicio?: string } = {}) => {
      const cliente = randomUUID(), vehiculo = randomUUID();
      await db.query("INSERT INTO taller_clientes VALUES ($1, $2, 'Nombre Privado', $3, $4, $5)",
        [cliente, tenant, options.telefono === undefined ? telefono : options.telefono, options.noContactar ?? false, options.aceptaWhatsApp ?? true]);
      await db.query("INSERT INTO taller_vehiculos VALUES ($1, $2, $3, $4, 'Modelo Libre ABC123', 2024, 'ABC123')",
        [vehiculo, tenant, cliente, options.marca ?? 'Audi']);
      await db.query(
        "INSERT INTO taller_ingresos (empresa_id,vehiculo_id,fecha_ingreso,motivo_visita,items_factura,estado) VALUES ($1,$2,$3,'Revisión',$4,'entregado')",
        [tenant, vehiculo, options.fecha ?? '2026-12-02T21:00:00Z', JSON.stringify([{ descripcion: options.servicio ?? 'Cambio de aceite Nombre Privado ABC123' }])]);
      return cliente;
    };
    const destinatario = await crear(empresa);
    await crear(empresa, { marca: 'BMW' });
    await crear(empresa, { fecha: '2026-12-02T19:59:59Z' });
    await crear(empresa, { fecha: '2026-12-03T20:00:00Z' });
    await crear(empresa, { servicio: 'Frenos' });
    await crear(empresa, { noContactar: true });
    await crear(empresa, { aceptaWhatsApp: false });
    await crear(empresa, { telefono: null });
    await crear(otra);
    const filtros = { marcas: ['Audi'], anio_min: 2024, servicio_contiene: 'aceite', atendidos_desde: '2026-12-03', atendidos_hasta: '2026-12-03' };
    const request = { empresa_id: empresa, user_email: 'admin@example.test', user: { id: admin, rol: 'admin' } };
    const view = await invoke(campanas.vistaPreviaCampana, { ...request, body: filtros });
    assert.equal(view.code, 200);
    assert.equal(view.body.total, 1);
    assert.equal(view.body.excluidos_no_contactar, 2);
    assert.equal(view.body.sin_telefono, 1);
    assert.equal(view.body.muestra[0].cliente_id, destinatario);
    assert.equal(view.body.resumen.servicio, 'aceite');
    assert.equal((await invoke(campanas.vistaPreviaCampana, { ...request, body: { ...filtros, sin_visita_desde: '2026-12-03' } })).body.total, 0);
    const fecha = new Date();
    fecha.setHours(fecha.getHours() - 1);
    await crear(empresa, { fecha: fecha.toISOString(), marca: 'Volvo' });
    const sugerencias = await invoke(campanas.sugerenciasCampanas, request);
    assert.equal(sugerencias.code, 200);
    assert.ok(sugerencias.body.length <= 3);

    for (const rol of ['tecnico', 'compras']) {
      const res = response();
      await requireRole('admin')({ ...request, user: { id: admin, rol } } as Request, res as unknown as Response,
        () => assert.fail('Rol no autorizado'));
      assert.equal(res.code, 403);
    }
    const cuerpo = { id: randomUUID(), segmento: filtros, objetivo: 'oferta' };
    // Números sí (años, cantidades); precios, monedas y porcentajes no.
    assert.ok(campanas.validarRedaccion('Hi {nombre}, your 2019 {vehiculo} at {taller}.'));
    assert.equal(campanas.validarRedaccion('Hi {nombre}, {vehiculo} at {taller}: AED 50 off.'), null);
    assert.equal(campanas.validarRedaccion('Hi {nombre}, {vehiculo} at {taller}: 10% off.'), null);
    assert.equal(campanas.validarCopyRedes('Hi {nombre} at {taller}'), null);
    assert.ok(campanas.validarCopyRedes('Visit {taller} for {oferta} #Audi'));

    const fallback = await invoke(campanas.redactarCampana, { ...request, body: cuerpo });
    assert.equal(fallback.body.fuente, 'plantilla');
    assert.match(fallback.body.mensaje, /\{oferta\}/);
    assert.match(fallback.body.copy_redes, /\{taller\}/);
    assert.equal(fallback.body.restantes, 2);
    assert.equal(prompts.length, 0);
    presupuestoAgotado = false;
    const id = randomUUID();
    const redactada = await invoke(campanas.redactarCampana, { ...request, body: { ...cuerpo, id } });
    assert.equal(redactada.body.fuente, 'ia');
    assert.match(redactada.body.copy_redes, /#Audi/);
    assert.equal(redactada.body.restantes, 2);
    assert.equal(prompts.length, 1);
    assert.doesNotMatch(prompts[0], /Nombre Privado|ABC123|971500001234|Modelo Libre/);
    assert.match(prompts[0], /Audi|audi/);
    // Regenerar: hasta 3 redacciones por campaña; la cuarta no llama a la IA.
    assert.equal((await invoke(campanas.redactarCampana, { ...request, body: { ...cuerpo, id } })).body.restantes, 1);
    assert.equal((await invoke(campanas.redactarCampana, { ...request, body: { ...cuerpo, id } })).body.restantes, 0);
    const agotada = await invoke(campanas.redactarCampana, { ...request, body: { ...cuerpo, id } });
    assert.equal(agotada.body.restantes, 0);
    assert.equal(agotada.body.fuente, 'ia');
    assert.equal(prompts.length, 3);
    assert.equal(cobros, 3);

    const guardada = await invoke(campanas.guardarCampana, { ...request, body: {
      id, nombre: 'Audi', mensaje: redactada.body.mensaje.replace('{oferta}', 'AED 50 off'), segmento: filtros,
    } });
    assert.equal(guardada.code, 201);
    const aprobar = (tenant: string) => invoke(campanas.aprobarCampana, { ...request, empresa_id: tenant, params: { id } });
    assert.equal((await aprobar(otra)).code, 404);
    assert.equal((await aprobar(empresa)).code, 200);
    assert.equal((await aprobar(empresa)).code, 200);
    const ver = (tenant: string) => invoke(campanas.verCampana, { ...request, empresa_id: tenant, params: { id } });
    assert.equal((await ver(otra)).code, 404);
    assert.equal((await invoke(campanas.listarCampanas, { ...request, empresa_id: otra })).body.length, 0);
    assert.equal((await ver(empresa)).body.destinatarios.length, 1);
    const marcar = (tenant: string) => invoke(campanas.marcarEnviadoCampana, {
      ...request, empresa_id: tenant, params: { id, clienteId: destinatario },
    });
    assert.equal((await marcar(otra)).code, 404);
    assert.equal((await marcar(empresa)).body.abrir_whatsapp, true);
    assert.equal((await marcar(empresa)).body.abrir_whatsapp, false);
    assert.equal((await ver(empresa)).body.estado, 'enviada');
    tenantTimezone = 'America/Bogota';
    assert.equal((await invoke(campanas.vistaPreviaCampana, { ...request, body: filtros })).body.total, 1);
    console.log('Campañas verificadas sobre PostgreSQL.');
  } finally {
    await db.query('ROLLBACK');
    await db.end();
    await pool.end();
  }
}
void main().catch(error => { console.error(error); process.exitCode = 1; });
