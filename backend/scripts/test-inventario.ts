import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { Client, type PoolClient } from 'pg';
import { randomUUID } from 'node:crypto';
import type { Request, Response } from 'express';

async function main() {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error('Define TEST_DATABASE_URL para un PostgreSQL desechable.');
  const destino = new URL(url);
  if (!['localhost', '127.0.0.1', '[::1]'].includes(destino.hostname) ||
      !/^\/[a-z0-9_]+_test$/.test(destino.pathname)) {
    throw new Error('TEST_DATABASE_URL debe apuntar a localhost y a una base con sufijo _test.');
  }

  const db = new Client({ connectionString: url });
  await db.connect();
  try {
    await db.query('BEGIN');
    const { rows: [estado] } = await db.query(
      "SELECT EXISTS (SELECT 1 FROM pg_tables WHERE schemaname='public' AND tablename LIKE 'taller_%') AS ocupada"
    );
    if (estado.ocupada) throw new Error('Usa una base desechable vacía.');
    // El esquema inicial de Supabase no está versionado por completo.
    await db.query(`
      CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
      CREATE SCHEMA IF NOT EXISTS auth;
      CREATE TABLE auth.users (id uuid PRIMARY KEY);
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULL::uuid $$;
      DO $$ BEGIN
        IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon; END IF;
        IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated; END IF;
        IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role; END IF;
      END $$;
      CREATE TABLE taller_empresas (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), slug text, nombre text);
      CREATE TABLE taller_empresas_correos (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), empresa_id uuid, email text, is_verified boolean NOT NULL DEFAULT false
      );
      CREATE TABLE taller_tecnicos (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), empresa_id uuid, nombre text);
      CREATE TABLE taller_clientes (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), empresa_id uuid, nombre_completo text, telefono text);
      CREATE TABLE taller_vehiculos (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), empresa_id uuid, cliente_id uuid, placa text, marca text, linea text);
      CREATE TABLE taller_ingresos (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), empresa_id uuid, vehiculo_id uuid, estado text,
        items_factura jsonb, diagnostico_mecanico jsonb, motivo_visita text, motivo_cancelacion text,
        kilometraje int NOT NULL DEFAULT 0, nivel_gasolina text, resena_estado text, estado_desde timestamptz,
        checklist_inventario jsonb, estado_carroceria jsonb, observaciones_recepcion text,
        fecha_ingreso timestamptz DEFAULT now(), updated_at timestamptz
      );
    `);
    const dir = path.join(__dirname, '../migrations');
    // Las dos creaciones históricas preceden a sus ALTER y FK. Railway las tiene en el baseline.
    const primero = ['create_bitacora.sql', 'create_gastos.sql'];
    const archivos = (await readdir(dir)).filter(f => f.endsWith('.sql')).sort();
    for (const archivo of [...primero, ...archivos.filter(f => !primero.includes(f))]) {
      try {
        // El baseline reemplazó la vista materializada antes de instalar CRM v2.
        if (archivo === 'crm_retention_v2.sql') await db.query('DROP MATERIALIZED VIEW IF EXISTS taller_mv_proximos_mantenimientos');
        await db.query(await readFile(path.join(dir, archivo), 'utf8'));
      } catch (error) {
        throw new Error(`Falló ${archivo}: ${(error as Error).message}`);
      }
    }
    // En producción las migraciones fechadas corren después de crear la regla de presentación
    // (en una base nueva el orden alfabético es el inverso). Se repiten en ese orden las que
    // borran restricciones por definición o tocan la regla, y la regla debe sobrevivir.
    for (const archivo of archivos.filter(f => /^\d/.test(f))) {
      const sql = await readFile(path.join(dir, archivo), 'utf8');
      if (/pg_get_constraintdef|inventario_presentacion_aceite/.test(sql)) await db.query(sql);
    }
    const regla = await db.query(`SELECT 1 FROM pg_constraint
      WHERE conrelid = 'taller_inventario_items'::regclass AND conname = 'inventario_presentacion_aceite'`);
    assert.equal(regla.rowCount, 1, 'Una migración borra inventario_presentacion_aceite: reemplazar solo la regla de base por su nombre');

    process.env.DATABASE_URL = url;
    process.env.SUPABASE_URL ||= 'http://localhost:1';
    process.env.SUPABASE_ANON_KEY ||= 'test-only';
    const { seguimientoDb } = await import('../src/config/seguimientoDb');
    const pool = seguimientoDb();
    // Ejecutar el código de producción en la misma sesión y transacción del fixture.
    pool.query = db.query.bind(db) as typeof pool.query;
    const { sugerirAceite, resumirAceites } = await import('../src/services/aceites.service');
    const { guardarItem, convertirRepuestoAAceite } = await import('../src/controllers/inventario.controller');
    const uno = async (sql: string, valores: unknown[] = []) => (await db.query(sql, valores)).rows[0];
    const { id: empresa } = await uno('INSERT INTO taller_empresas DEFAULT VALUES RETURNING id');
    const { id: otra } = await uno('INSERT INTO taller_empresas DEFAULT VALUES RETURNING id');
    const { checkInChat, listChats, summarizeChats } = await import('../src/controllers/chatSession.controller');
    const { supabase } = await import('../src/config/supabase');
    const { bogotaDayBounds, bogotaToday } = await import('../src/utils/dateUtils');
    const { createIngreso } = await import('../src/controllers/ingresos.controller');
    // Mantiene todo el fixture dentro de su transacción sin abrir otra conexión.
    Object.defineProperty(pool, 'connect', { value: async () => ({
      query: (sql: string, params?: unknown[]) => {
        if (sql === 'BEGIN') return db.query('SAVEPOINT endpoint');
        if (sql === 'COMMIT') return db.query('RELEASE SAVEPOINT endpoint');
        if (sql === 'ROLLBACK') return db.query('ROLLBACK TO SAVEPOINT endpoint');
        return db.query(sql, params);
      },
      release() {},
    }) as PoolClient });
    await db.query('SAVEPOINT pruebas_chat');
    const { id: clienteChat } = await uno('INSERT INTO taller_clientes (empresa_id) VALUES ($1) RETURNING id', [empresa]);
    const auto = async (taller: string, cliente: string | null) => (await uno(
      "INSERT INTO taller_vehiculos (empresa_id,cliente_id,placa) VALUES ($1,$2,'ABC123') RETURNING id", [taller,cliente])).id;
    const autoChat = await auto(empresa, clienteChat);
    const crearSesion = async (cliente: string | null, vehiculo: string | null) => (await uno(
      `INSERT INTO taller_chat_sesiones (empresa_id, token_hash, expira_en, estado, cliente_id, vehiculo_id)
       VALUES ($1,$2,now()+interval '1 day','escalado',$3,$4) RETURNING id`, [empresa, randomUUID(), cliente, vehiculo])).id;
    const llamar = async (handler: typeof checkInChat, req: object) => {
      const response = {
        code: 200, body: undefined as any,
        status(code: number) { this.code = code; return this; },
        sendStatus(code: number) { this.code = code; return this; },
        json(body: any) { this.body = body; return this; },
      };
      await handler({ query: {}, ...req } as Request, response as unknown as Response);
      return response;
    };
    const asesor = 'asesor@example.com';
    const solicitud = { empresa_id: empresa, user_email: asesor, user: { rol: 'tecnico' },
      body: { motivo_visita: 'Cambio de aceite', idempotency_key: randomUUID() } };
    const registrar = (id: string, extra = {}) => llamar(checkInChat, { ...solicitud, params: { id }, ...extra });
    const sesion = await crearSesion(clienteChat, autoChat);
    assert.equal((await registrar(sesion, { user: { rol: 'compras' } })).code, 403);
    assert.equal((await registrar(sesion, { empresa_id: otra })).code, 404);
    assert.equal((await registrar(await crearSesion(clienteChat, await auto(otra, null)))).code, 404);
    assert.equal((await registrar(await crearSesion(null, autoChat))).body.error, 'vinculo_requerido');
    const alta = await registrar(sesion);
    assert.equal(alta.code, 201);
    assert.equal(alta.body.estado, 'recepcion');
    const ordenChat = alta.body.ingreso_id;
    for (const extra of [{}, { body: { ...solicitud.body, idempotency_key: randomUUID() } }]) {
      const repetido = await registrar(sesion, extra);
      assert.equal(repetido.code, 200);
      assert.equal(repetido.body.ingreso_id, ordenChat);
    }
    const activo = await registrar(await crearSesion(clienteChat, autoChat));
    assert.equal(activo.code, 409);
    assert.deepEqual(activo.body, { error: 'ingreso_activo', ingreso_id: ordenChat });
    const ordenRegistrada = await uno('SELECT estado_desde, kilometraje FROM taller_ingresos WHERE empresa_id = $1 AND id = $2',
      [empresa, ordenChat]);
    assert.ok(ordenRegistrada.estado_desde);
    assert.equal(ordenRegistrada.kilometraje, null);
    assert.deepEqual((await uno('SELECT metadata FROM taller_ingresos_bitacora WHERE empresa_id = $1 AND ingreso_id = $2',
      [empresa, ordenChat])).metadata, { motivo_visita: 'Cambio de aceite', origen: 'Chat web', autor: asesor });
    assert.deepEqual((await db.query('SELECT autor, contenido FROM taller_chat_mensajes WHERE empresa_id = $1 AND sesion_id = $2',
      [empresa, sesion])).rows, [{ autor: 'asesor', contenido: 'Registramos el ingreso de tu vehículo ABC123. Te avisaremos cuando avance.' }]);
    const reqManual = { empresa_id: empresa, body: { vehiculo_id: await auto(empresa, clienteChat), kilometraje: 200 } };
    const manual = await llamar(createIngreso, reqManual);
    assert.equal(manual.code, 201, JSON.stringify(manual.body));
    assert.equal(manual.body.estado, 'recepcion');
    assert.equal(manual.body.kilometraje, 200);
    assert.equal((await llamar(createIngreso, reqManual)).code, 400);
    const day = bogotaToday(new Date(), 'Asia/Dubai');
    const { startISO } = bogotaDayBounds(day, day, 'Asia/Dubai');
    const addCase = async (state: string, message: string | null, wait: number | null, created = startISO) => {
      const { id } = await uno(`INSERT INTO taller_chat_sesiones
        (empresa_id, token_hash, estado, created_at, expira_en, escalado_en, primera_respuesta_humana_en)
        VALUES ($1,$2,$3,$4::timestamptz,now()+interval '1 day',
          CASE WHEN $3 = 'bot' THEN NULL ELSE $4::timestamptz - make_interval(secs => COALESCE($5::int, 0)) END,
          CASE WHEN $5::int IS NOT NULL THEN $4::timestamptz END) RETURNING id`,
      [empresa, randomUUID(), state, created, wait]);
      if (message) await db.query(`INSERT INTO taller_chat_mensajes (empresa_id,sesion_id,autor,contenido)
        VALUES ($1,$2,'cliente',$3)`, [empresa, id, message]);
      return id;
    };
    const bot = await addCase('bot', 'Primera consulta', null);
    await db.query("INSERT INTO taller_chat_mensajes (empresa_id,sesion_id,autor,contenido,created_at) VALUES ($1,$2,'bot',$3,statement_timestamp())",
      [empresa, bot, 'x'.repeat(150)]);
    const pendienteAsesor = await addCase('escalado', 'Esperando asesor', null);
    await addCase('bot', null, null);
    await addCase('humano', 'Consulta respondida', 60);
    await addCase('cerrado', 'Consulta cerrada', 180);
    await addCase('cerrado', 'Respuesta del día anterior', 600, new Date(Date.parse(startISO) - 1000).toISOString());
    const list = await llamar(listChats, { empresa_id: empresa });
    assert.equal(list.code, 200);
    assert.equal(list.body.length, 3);
    assert.equal(list.body[0].id, pendienteAsesor);
    const consulta = list.body.find((item: { id: string }) => item.id === bot);
    assert.equal(consulta.resumen, 'Primera consulta');
    assert.equal(consulta.ultimo_mensaje.length, 120);
    assert.deepEqual((await llamar(listChats, { empresa_id: otra })).body, []);
    const originalFrom = supabase.from;
    supabase.from = (() => ({ select: () => ({ eq: (_key: string, value: string) => {
      assert.equal(value, empresa);
      return { single: async () => ({ data: { timezone: 'Asia/Dubai' }, error: null }) };
    } }) })) as unknown as typeof supabase.from;
    try {
      const summary = await llamar(summarizeChats, { empresa_id: empresa });
      assert.equal(summary.code, 200);
      assert.deepEqual(summary.body, { pendientes: 1, sin_escalar_hoy: 1, respondidas_hoy: 2,
        tiempo_promedio_respuesta_seg: 120, peor_tiempo_respuesta_seg: 180,
        tomadas_por_asesor_hoy: 0, escaladas_por_cliente_hoy: 0, perdidas_30d: 0 });
    } finally { supabase.from = originalFrom; }
    await db.query('ROLLBACK TO SAVEPOINT pruebas_chat');
    const { id: admin } = await uno(
      'INSERT INTO taller_empresas_correos (empresa_id, rol, is_verified) VALUES ($1, $2, true) RETURNING id', [empresa, 'admin']);
    await db.query('SAVEPOINT ultimo_admin');
    await assert.rejects(db.query(
      'UPDATE taller_empresas_correos SET rol = $1 WHERE empresa_id = $2 AND id = $3', ['tecnico', empresa, admin]), { code: 'PT409' });
    await db.query('ROLLBACK TO SAVEPOINT ultimo_admin');
    const { id: vehiculo } = await uno('INSERT INTO taller_vehiculos (empresa_id) VALUES ($1) RETURNING id', [empresa]);
    const crear = async (codigo: string, viscosidad = '5W-30') => (await uno(
      `INSERT INTO taller_inventario_items (empresa_id,codigo,nombre,unidad,es_granel,capacidad_envase,tipo_producto,viscosidad)
       VALUES($1,$2,$2,'litro',true,208.198,'aceite',$3) RETURNING id`, [empresa,codigo,viscosidad])).id;
    const item = await crear('Caneca');
    const pendiente = await crear('Pendiente', '20W-50');
    const abierto = await crear('Abierto', '80W-90');
    const mov = (producto: string, tipo: string, datos: object) => uno(
      'SELECT * FROM registrar_movimiento_inventario($1,$2,$3,$4,$5)',
      [empresa,producto,tipo,JSON.stringify(datos),'pruebas@example.com']
    );
    const stock = async (producto: string) => Number((await uno('SELECT stock_actual FROM taller_inventario_items WHERE empresa_id=$1 AND id=$2',[empresa,producto])).stock_actual);
    const orden = async (producto: string) => (await uno(
      "INSERT INTO taller_ingresos (empresa_id,vehiculo_id,estado,items_factura) VALUES ($1,$2,'en_reparacion',$3) RETURNING id",
      [empresa,vehiculo,JSON.stringify([{id:'aceite',tipo:'repuesto',inventario_item_id:producto,cantidad:3.785,
        unidad_captura:'cuarto',cantidad_captura:4,precio_unitario:26000,total:98420.72}])]
    )).id;
    const entregar = (id: string, previo = 'en_reparacion') => uno(
      "SELECT actualizar_orden_inventario_operativo($1,$2,'{\"estado\":\"entregado\"}',$3,$4,NULL) AS faltantes",
      [empresa,id,'pruebas@example.com',previo]);
    const medir = (producto: string, medido: number, saldo: number, porDescontar: number, usado: number) =>
      mov(producto,'AJUSTE',{stock_medido:medido,stock_esperado:saldo,por_descontar_esperado:porDescontar,litros_despachados_sin_descontar:usado});

    const compra = await mov(item,'ENTRADA',{presentacion:'tambor',cantidad_presentacion:1,costo_presentacion:2081980,registrar_gasto:true});
    assert.equal(await stock(item),208.198);
    assert.equal(Math.round(await stock(item)/0.946353),220);
    assert.equal(Number(compra.costo_unitario),10000);
    assert.equal(Number((await uno('SELECT monto FROM taller_gastos WHERE empresa_id=$1 AND id=$2',[empresa,compra.gasto_id])).monto),2081980);

    const entregada = await orden(item);
    assert.deepEqual((await entregar(entregada)).faltantes,[]);
    assert.equal(await stock(item),204.413);

    const sinStock = await orden(pendiente);
    assert.deepEqual((await entregar(sinStock)).faltantes,['Pendiente']);
    await db.query('SAVEPOINT compra_pendiente');
    await assert.rejects(medir(pendiente,0,0,3.785,0),{code:'22023'});
    await db.query('ROLLBACK TO SAVEPOINT compra_pendiente');
    assert.equal(Number((await medir(pendiente,0,0,3.785,3.785)).cantidad),3.785);
    assert.deepEqual((await entregar(sinStock,'entregado')).faltantes,[]);
    assert.equal(await stock(pendiente),0);

    await mov(abierto,'ENTRADA',{cantidad:10,costo_unitario:10});
    await orden(abierto);
    assert.equal(Number((await medir(abierto,5.215,10,3.785,3.785)).cantidad),-1);

    const { id: galon } = await uno("INSERT INTO taller_inventario_items(empresa_id,codigo,nombre,unidad) VALUES($1,'GAL','Galón','galón') RETURNING id",[empresa]);
    await mov(galon,'ENTRADA',{cantidad:10,costo_unitario:10});
    async function editar(id: string, body: object) {
      let status = 200;
      const res = { status(code: number) { status=code; return this; }, json() {} } as unknown as Response;
      await guardarItem({ empresa_id:empresa, params:{id}, body } as unknown as Request,res);
      return status;
    }
    const aceiteTarro = { codigo:'TAR', nombre:'Tarro', unidad:'und', tipo_producto:'aceite',
      es_granel:false, contenido_litros:0.946, precio_venta:100, stock_minimo:0 };
    const granel = { ...aceiteTarro, unidad:'litro', es_granel:true, capacidad_envase:208.198 };
    assert.equal(await editar(galon,{ ...aceiteTarro, codigo:'GAL' }),409);
    assert.equal(await stock(galon),10);
    const {id: tarro} = await uno(`INSERT INTO taller_inventario_items
      (empresa_id,codigo,nombre,unidad,tipo_producto,contenido_litros) VALUES($1,'TAR','Tarro','und','aceite',0.946) RETURNING id`,[empresa]);
    await mov(tarro,'ENTRADA',{cantidad:2,costo_unitario:10});
    assert.equal(await editar(tarro,granel),409);
    assert.equal(await stock(tarro),2);
    await mov(tarro,'AJUSTE',{cantidad:-2});
    assert.equal(await editar(tarro,{ ...aceiteTarro, contenido_litros:3.785 }),409);
    assert.equal(await stock(tarro),0);
    assert.equal(await editar(tarro,{ ...aceiteTarro, viscosidad:'5W-30', precio_venta:200 }),200);

    // Stock inicial: entra con su costo, en la presentación elegida y junto con el producto.
    async function crearProducto(body: object) {
      let status = 201; let cuerpo: any;
      const res = { status(code: number) { status=code; return this; }, json(b: unknown) { cuerpo=b; } } as unknown as Response;
      await guardarItem({ empresa_id:empresa, user_email:'prueba@taller.test', params:{}, body } as unknown as Request,res).catch(e => { status = 500; cuerpo = e; });
      return { status, cuerpo };
    }
    const inicial = await crearProducto({ ...aceiteTarro, codigo:'INI-T', stock_inicial:4, costo_inicial:25000 });
    assert.equal(inicial.status,201,String(inicial.cuerpo?.message ?? JSON.stringify(inicial.cuerpo)));
    assert.equal(Number(inicial.cuerpo.stock_actual),4);
    assert.equal(Number(inicial.cuerpo.costo_promedio),25000);
    const inicialGranel = await crearProducto({ ...granel, codigo:'INI-G', stock_inicial:2, costo_inicial:80000, presentacion_inicial:'galón' });
    assert.equal(inicialGranel.status,201);
    assert.ok(Math.abs(Number(inicialGranel.cuerpo.stock_actual) - 7.571) < 0.002, 'dos galones en litros');
    assert.ok(Math.abs(Number(inicialGranel.cuerpo.costo_promedio) - 160000/7.571) < 0.01, 'costo por litro');
    assert.equal((await crearProducto({ ...aceiteTarro, codigo:'INI-X', stock_inicial:4 })).status,400);
    assert.equal((await crearProducto({ ...granel, codigo:'INI-Y', stock_inicial:2, costo_inicial:1 })).status,400);
    // Si la entrada falla, el producto no queda creado.
    assert.notEqual((await crearProducto({ ...granel, codigo:'INI-Z', stock_inicial:0.0015, costo_inicial:1, presentacion_inicial:'galón' })).status,201);
    assert.equal((await uno("SELECT count(*)::int AS n FROM taller_inventario_items WHERE empresa_id=$1 AND codigo='INI-Z'",[empresa])).n,0);

    // La base exige presentación coherente aunque una migración toque las reglas de base_aceite.
    for (const [caso, sql] of [
      ['repuesto con viscosidad', "INSERT INTO taller_inventario_items(empresa_id,codigo,nombre,unidad,viscosidad) VALUES($1,'R-V','R','und','5W-30')"],
      ['tarro sin unidad und', "INSERT INTO taller_inventario_items(empresa_id,codigo,nombre,unidad,tipo_producto,contenido_litros) VALUES($1,'T-G','T','galón','aceite',3.785)"],
      ['granel con contenido', "INSERT INTO taller_inventario_items(empresa_id,codigo,nombre,unidad,es_granel,capacidad_envase,tipo_producto,contenido_litros) VALUES($1,'G-C','G','litro',true,208,'aceite',1)"],
    ]) {
      await db.query('SAVEPOINT presentacion');
      await assert.rejects(db.query(sql,[empresa]),{ code:'23514', constraint:'inventario_presentacion_aceite' },caso);
      await db.query('ROLLBACK TO SAVEPOINT presentacion');
    }
    // Pasar a Aceites conserva stock y respeta la regla.
    const { id: suelto } = await uno("INSERT INTO taller_inventario_items(empresa_id,codigo,nombre,unidad) VALUES($1,'CONV','Aceite suelto','galón') RETURNING id",[empresa]);
    await mov(suelto,'ENTRADA',{cantidad:3,costo_unitario:10});
    const convertir = async (body: object) => {
      let status = 200; let data: any;
      const res = { status(code: number) { status=code; return this; }, json(x: unknown) { data=x; } } as unknown as Response;
      await convertirRepuestoAAceite({ empresa_id:empresa, params:{id:suelto}, body } as unknown as Request,res);
      return { status, data };
    };
    assert.equal((await convertir({ es_granel:true, capacidad_envase:208 })).status,400);
    const convertido = await convertir({ es_granel:false, contenido_litros:3.785, viscosidad:'20w50', base_aceite:'full_sintetico' });
    assert.equal(convertido.status,200);
    assert.deepEqual([convertido.data.tipo_producto,convertido.data.unidad,convertido.data.viscosidad],['aceite','und','20W-50']);
    assert.equal(await stock(suelto),3);
    assert.equal((await convertir({ es_granel:false, contenido_litros:3.785 })).status,409);
    assert.equal(await editar(item,{ ...granel, codigo:'Caneca', capacidad_envase:200 }),409);
    assert.equal(await stock(item),204.413);

    const venta = await mov(item,'SALIDA_VENTA',{cantidad:1.893,precio_unitario:26000,
      unidad_captura_venta:'cuarto',cantidad_captura_venta:2,precio_captura_venta:24605.18});
    assert.equal(Number(venta.precio_unitario),26000);
    assert.equal(await stock(item),202.52);
    assert.equal(Number(venta.importe_venta),49210.36);
    const fechaMostrador = (await uno("SELECT ($1::timestamptz AT TIME ZONE 'America/Bogota')::date::text AS fecha",[venta.created_at])).fecha;
    assert.equal(Number((await uno('SELECT ingreso FROM consultar_ventas_mostrador($1,$2,$2) WHERE id=$3',[empresa,fechaMostrador,venta.id])).ingreso),49210.36);
    assert.equal(Number((await uno('SELECT ingreso FROM resumir_ventas_mostrador_por_dia($1,$2) WHERE fecha=$2',[empresa,fechaMostrador])).ingreso),49210.36);

    const nueva = await orden(item);
    await entregar(nueva);
    await db.query("UPDATE taller_ingresos_bitacora SET created_at='2026-10-12T16:00:00Z' WHERE empresa_id=$1 AND tipo_evento='entrega'",[empresa]);
    await db.query("UPDATE taller_ingresos_bitacora SET created_at='2026-11-26T16:00:00Z' WHERE empresa_id=$1 AND ingreso_id=$2 AND tipo_evento='entrega'",[empresa,nueva]);
    const sugerencia = await sugerirAceite(empresa,vehiculo);
    assert.equal(sugerencia.fecha,'2026-11-26');
    assert.equal(Number(sugerencia.cantidad_captura),4);
    assert.equal(sugerencia.producto.id,item);
    assert.equal(await sugerirAceite(otra,vehiculo),null);
    await db.query('UPDATE taller_inventario_items SET activo=false WHERE empresa_id=$1 AND id=$2',[empresa,item]);
    const sustituto = await crear('Alternativa');
    await mov(sustituto,'ENTRADA',{cantidad:10,costo_unitario:10});
    assert.equal((await sugerirAceite(empresa,vehiculo)).producto.id,sustituto);
    const resumen = await resumirAceites(empresa,'2026-11-26','2026-11-26');
    assert.equal(resumen.viscosidades.find((v: { viscosidad:string }) => v.viscosidad==='5W-30').ordenes,4);
    assert.equal(resumen.ordenes_con_costo,1);
    await pool.end();
    console.log(`Inventario verificado sobre ${archivos.length} migraciones.`);
  } finally {
    await db.query('ROLLBACK').catch(() => {});
    await db.end();
  }
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
