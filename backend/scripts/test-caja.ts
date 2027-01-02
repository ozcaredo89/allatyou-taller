import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { Client } from 'pg';
import { randomUUID } from 'node:crypto';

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
        kilometraje int, nivel_gasolina text, resena_estado text, estado_desde timestamptz,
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

    // En producción las migraciones fechadas de Caja corrieron después de las demás; se repiten en ese orden.
    for (const archivo of archivos.filter(f => /^\d/.test(f) && f >= '20261201')) {
      const sql = await readFile(path.join(dir, archivo), 'utf8');
      if (sql.includes('taller_cuentas_dinero')) await db.query(sql);
    }
    const uno = async (sql: string, values: unknown[] = []) => (await db.query(sql, values)).rows[0];
    const rechazado = async (sql: string, values: unknown[], code: string) => {
      await db.query('SAVEPOINT autorizado');
      await assert.rejects(db.query(sql, values), { code });
      await db.query('ROLLBACK TO SAVEPOINT autorizado');
    };
    const e = (await uno("INSERT INTO taller_empresas (timezone) VALUES ('America/Bogota') RETURNING id")).id;
    const otra = (await uno("INSERT INTO taller_empresas (timezone) VALUES ('Asia/Dubai') RETURNING id")).id;
    const { hoy, ayer, manana } = await uno('SELECT caja_hoy($1)::text hoy,(caja_hoy($1)-1)::text ayer,(caja_hoy($1)+1)::text manana', [e]);
    assert.equal((await uno("SELECT caja_hoy($1,'2026-12-01 02:30+00')::text AS fecha", [e])).fecha, '2026-11-30');
    assert.equal((await uno("SELECT caja_hoy($1,'2026-12-01 02:30+00')::text AS fecha", [otra])).fecha, '2026-12-01');
    const vieja = (await uno("INSERT INTO taller_ingresos(empresa_id,estado,items_factura) VALUES($1,'entregado','[{\"total\":800000}]') RETURNING id", [e])).id;
    const crear = (empresa: string, nombre: string) => uno("SELECT (caja_guardar_cuenta($1,NULL,jsonb_build_object('nombre',$2::text,'tipo','efectivo'))).id", [empresa,nombre]);
    const efectivo = (await crear(e,'Efectivo')).id;
    const banco = (await crear(e,'Banco')).id;
    const ajena = (await crear(otra,'Efectivo')).id;
    // Llave, número o datáfono: se guarda limpio, aparece en saldos y tiene tope de 120 caracteres.
    const datafono = (await uno("SELECT (caja_guardar_cuenta($1,NULL,jsonb_build_object('nombre','Datáfono Bold','tipo','datafono','detalle','  Bold  '))).id", [e])).id;
    assert.equal((await uno('SELECT detalle FROM taller_cuentas_saldos WHERE id=$1',[datafono])).detalle,'Bold');
    await db.query("SELECT caja_guardar_cuenta($1,$2,jsonb_build_object('detalle','  '))",[e,datafono]);
    assert.equal((await uno('SELECT detalle FROM taller_cuentas_dinero WHERE id=$1',[datafono])).detalle,null);
    await rechazado("SELECT caja_guardar_cuenta($1,NULL,jsonb_build_object('nombre','Nequi','tipo','billetera','detalle',repeat('9',121)))",[e],'23514');
    await rechazado("SELECT caja_guardar_cuenta($1,NULL,jsonb_build_object('nombre','X','tipo','tarjeta'))",[e],'23514');
    await db.query('UPDATE taller_cuentas_dinero SET activa=false WHERE id=$1',[datafono]);
    assert.equal((await uno('SELECT caja_desde::text FROM taller_empresas WHERE id=$1',[e])).caja_desde,hoy);
    assert.equal((await uno('SELECT count(*)::int total FROM taller_caja_por_cobrar WHERE id=$1',[vieja])).total,0);
    const pago = (cuenta: string,monto: number) => JSON.stringify([{ cuenta_id: cuenta,monto }]);
    const abonar = 'SELECT caja_abonar($1,$2,$3,NULL,$4,$5)';
    await rechazado(abonar,[e,vieja,pago(efectivo,5),'admin@example.test',randomUUID()],'22023');
    const orden = (await uno("INSERT INTO taller_ingresos(empresa_id,estado,items_factura) VALUES($1,'en_reparacion','[{\"total\":800000}]') RETURNING id",[e])).id;
    const entrega = 'SELECT caja_cambiar_orden($1,$2,$3,$4,$5,NULL,false,$6,NULL,$7,$8,$9)';
    const pagos = JSON.stringify([{cuenta_id:efectivo,monto:300000},{cuenta_id:banco,monto:500000}]);
    const op = randomUUID();
    await rechazado(entrega,[e,orden,'{"estado":"entregado"}','operador@example.test','en_reparacion',pago(ajena,5),op,null,false],'22023');
    await db.query(entrega,[e,orden,'{"estado":"entregado"}','operador@example.test','en_reparacion',pagos,op,null,false]);
    await db.query(abonar,[e,orden,pagos,'admin@example.test',op]);
    await rechazado(abonar,[e,orden,pago(banco,1),'admin@example.test',randomUUID()],'22023');
    await rechazado(abonar,[otra,orden,pago(ajena,1),'admin@example.test',randomUUID()],'P0002');
    const saldo = async (cuenta: string) => Number((await uno('SELECT saldo FROM taller_cuentas_saldos WHERE empresa_id=$1 AND id=$2',[e,cuenta]))?.saldo ?? 0);
    assert.equal(await saldo(efectivo),300000);
    assert.equal(await saldo(banco),500000);
    assert.equal((await uno('SELECT estado_pago FROM taller_ingresos WHERE id=$1',[orden])).estado_pago,'pagado');
    const reabrir = [e,orden,'{"estado":"en_reparacion"}','admin@example.test','entregado',null,null,null,true];
    await rechazado(entrega,reabrir,'22023');
    await rechazado(entrega,[...reabrir.slice(0,7),true,false],'42501');
    await db.query(entrega,[...reabrir.slice(0,7),true,true]);
    assert.equal(await saldo(efectivo),0);
    assert.equal(await saldo(banco),0);
    const gastoSql = "INSERT INTO taller_gastos(empresa_id,fecha,descripcion,monto,cuenta_id) VALUES($1,$2,'Compra',50,$3) RETURNING id";
    await rechazado(gastoSql,[e,manana,efectivo],'22023');
    await rechazado(gastoSql,[e,hoy,ajena],'22023');
    const gasto = (await uno(gastoSql,[e,ayer,efectivo])).id;
    assert.equal(await saldo(efectivo),0);
    await rechazado('UPDATE taller_gastos SET fecha=$1 WHERE id=$2',[hoy,gasto],'22023');
    await db.query('UPDATE taller_gastos SET fecha=$1,cuenta_id=$3 WHERE id=$2',[hoy,gasto,efectivo]);
    assert.equal(await saldo(efectivo),-50);
    await db.query('UPDATE taller_gastos SET monto=70,cuenta_id=$2 WHERE id=$1',[gasto,banco]);
    assert.equal(await saldo(efectivo),0);
    assert.equal(await saldo(banco),-70);
    await db.query('UPDATE taller_gastos SET fecha=$1 WHERE id=$2',[ayer,gasto]);
    assert.equal(await saldo(banco),0);
    await db.query('UPDATE taller_gastos SET fecha=$1,cuenta_id=$3 WHERE id=$2',[hoy,gasto,banco]);
    await db.query('DELETE FROM taller_gastos WHERE id=$1',[gasto]);
    assert.equal((await uno('SELECT count(*)::int total FROM taller_movimientos_dinero WHERE gasto_id=$1 AND anulado',[gasto])).total,3);
    const plantilla=(await uno("INSERT INTO taller_gastos_recurrentes(empresa_id,nombre,monto_estimado,frecuencia) VALUES($1,'Arriendo',80,'mensual') RETURNING id",[e])).id;
    assert.equal((await uno('SELECT count(*)::int total FROM taller_movimientos_dinero WHERE empresa_id=$1 AND NOT anulado',[e])).total,0);
    await db.query("INSERT INTO taller_gastos(empresa_id,fecha,descripcion,monto,cuenta_id,tipo,plantilla_id) VALUES($1,$2,'Arriendo',80,$3,'recurrente',$4)",[e,hoy,efectivo,plantilla]);
    assert.equal(await saldo(efectivo),-80);
    await db.query("SELECT caja_registrar_movimiento($1,$2,$3,'transferencia',20,NULL,NULL,'prueba',NULL,NULL)",[e,banco,efectivo]);
    assert.equal(await saldo(efectivo)+await saldo(banco),-80);
    assert.deepEqual((await uno('SELECT caja_resumen($1,$2,$2,NULL) AS resumen',[e,hoy])).resumen,{entradas:0,salidas:80});
    await db.query("SELECT caja_registrar_movimiento($1,$2,NULL,'ajuste',10,NULL,'Conteo','prueba',NULL,-60)",[e,efectivo]);
    assert.equal(await saldo(efectivo),10);
    const producto=(await uno("INSERT INTO taller_inventario_items(empresa_id,codigo,nombre,stock_actual,costo_promedio) VALUES($1,'R','Repuesto',10,20) RETURNING id",[e])).id;
    const inventario = 'SELECT caja_movimiento_inventario($1,$2,$3,$4,$5) AS mov';
    const venta = { cantidad: 2,precio_unitario: 65,cuenta_id: efectivo,operacion_id: randomUUID() };
    const registrar = (tipo: string, datos: object) => uno(inventario,[e,producto,tipo,JSON.stringify(datos),'admin@example.test']);
    const { mov } = await registrar('SALIDA_VENTA',venta);
    await registrar('SALIDA_VENTA',venta);
    assert.equal(await saldo(efectivo),140);
    await registrar('ANULACION',{anula_movimiento_id:mov.id});
    assert.equal(await saldo(efectivo),10);
    await db.query("SELECT set_config('app.caja_cuenta_compra','previa',true)");
    const compra = await registrar('ENTRADA',{ cantidad:1,costo_unitario:20,registrar_gasto:true,cuenta_id:banco });
    assert.equal((await uno("SELECT current_setting('app.caja_cuenta_compra',true) AS valor")).valor,'previa');
    assert.equal((await uno('SELECT cuenta_id FROM taller_gastos WHERE id=$1',[compra.mov.gasto_id])).cuenta_id,banco);
    await registrar('ANULACION',{anula_movimiento_id:compra.mov.id});
    assert.equal(await saldo(banco),-20);
    const ultimo = await uno('SELECT saldo_acumulado FROM taller_caja_movimientos WHERE empresa_id=$1 AND cuenta_id=$2 ORDER BY fecha DESC,created_at DESC,id DESC LIMIT 1',[e,efectivo]);
    assert.equal(Number(ultimo.saldo_acumulado),await saldo(efectivo));
    await rechazado('SELECT caja_fijar_inicio($1,$2)',[e,ayer],'22023');
    process.env.DATABASE_URL = url;
    process.env.SUPABASE_URL = 'https://example.invalid';
    process.env.SUPABASE_ANON_KEY = 'fixture-only';
    process.env.JWT_SECRET = 'fixture-only';
    const { seguimientoDb } = await import('../src/config/seguimientoDb');
    const pool = seguimientoDb();
    pool.query = db.query.bind(db) as typeof pool.query;
    const { supabase } = await import('../src/config/supabase');
    const usuarios = new Map(['admin','tecnico','compras'].map(role => [role,randomUUID()]));
    Object.defineProperty(supabase,'from',{ value: (tabla: string) => {
      assert.equal(tabla,'taller_empresas_correos');
      const filtros: Record<string,string> = {};
      const chain = {
        select: () => chain,
        eq: (key: string,value: string) => { filtros[key]=value; return chain; },
        maybeSingle: async () => {
          const rol = filtros.email.split('@')[0];
          return { data: filtros.empresa_id===e && (!filtros.rol || filtros.rol===rol)
            ? { id: usuarios.get(rol), rol } : null, error: null };
        },
      };
      return chain;
    }});
    const { cuentasRoutes, movimientosRoutes } = await import('../src/routes/cuentas.routes');
    const { default: recorridosRoutes } = await import('../src/routes/recorridos.routes');
    const { default: express } = await import('express');
    const { default: jwt } = await import('jsonwebtoken');
    const app = express();
    app.use(express.json());
    app.use('/api/cuentas',cuentasRoutes);
    app.use('/api/movimientos',movimientosRoutes);
    app.use('/api/recorridos',recorridosRoutes);
    const server = app.listen(0,'127.0.0.1');
    try {
      await new Promise<void>(resolve => server.once('listening',resolve));
      const address = server.address();
      assert.ok(address && typeof address==='object');
      const llamar = (rol: string, ruta: string, method = 'GET') => fetch('http://127.0.0.1:'+address.port+'/api/'+ruta,
        { method, headers: { Authorization: 'Bearer '+jwt.sign({ empresa_id:e,email:rol+'@example.test',user_id:usuarios.get(rol) },'fixture-only') } });
      for (const rol of ['admin','tecnico','compras']) {
        const response = await llamar(rol,'cuentas/opciones');
        assert.equal(response.status,200);
        const opciones = await response.json() as { cuentas: Array<Record<string,unknown>> };
        assert.equal(opciones.cuentas.length,2);
        assert.ok(opciones.cuentas.every(c => !('saldo' in c) && !('saldo_inicial' in c)));
        for (const ruta of ['cuentas/saldos','cuentas/por-cobrar','movimientos']) {
          assert.equal((await llamar(rol,ruta)).status,rol==='admin' ? 200 : 403);
        }
      }
      assert.equal((await llamar('admin','recorridos/tu-caja','PUT')).status,204);
      assert.deepEqual(await (await llamar('admin','recorridos/tu-caja')).json(),{visto:true});
      assert.deepEqual(await (await llamar('tecnico','recorridos/tu-caja')).json(),{visto:false});
    } finally { await new Promise<void>((resolve,reject) => server.close(err => err ? reject(err) : resolve())); }

    // La huella de Reportes cambia aunque la escritura no toque updated_at.
    const { obtenerHuellaFinanzas } = await import('../src/services/finanzas');
    const huella = async () => (await obtenerHuellaFinanzas(e, db))!.hashTotalBase;
    const cambiaHuella = async (caso: string, sql: string, values: unknown[]) => {
      const antes = await huella();
      assert.equal(await huella(), antes, 'La huella debe ser estable sin cambios');
      const { rowCount } = await db.query(sql, values);
      assert.ok(rowCount, caso + ': no modificó ninguna fila');
      assert.notEqual(await huella(), antes, caso + ' debe renovar la caché de Reportes');
    };
    const fijo = (await uno("INSERT INTO taller_gastos(empresa_id,fecha,descripcion,monto,cuenta_id) VALUES($1,$2,'Servicios',90,$3) RETURNING id",[e,hoy,banco])).id;
    const categoria = (await uno("INSERT INTO taller_categorias_gastos(empresa_id,nombre) VALUES($1,'Local huella') RETURNING id",[e])).id;
    await cambiaHuella('Vincular gastos en bloque','SELECT actualizar_vinculos_gastos($1,$2::jsonb)',
      [e,JSON.stringify([{gasto_id:fijo,ingreso_id:orden,item_id:null}])]);
    await cambiaHuella('Renombrar un gasto recurrente',"UPDATE taller_gastos_recurrentes SET nombre='Arriendo local' WHERE id=$1",[plantilla]);
    await cambiaHuella('Cambiar la categoría de un gasto recurrente','UPDATE taller_gastos_recurrentes SET categoria_id=$2 WHERE id=$1',[plantilla,categoria]);
    console.log('Caja y permisos verificados en el esquema de main.');
  } finally {
    await db.query('ROLLBACK');
    await db.end();
  }
}
void main().catch(error => { console.error(error); process.exitCode = 1; });
