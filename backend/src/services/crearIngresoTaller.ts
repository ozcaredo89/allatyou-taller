import type { PoolClient } from 'pg';
import { seguimientoDb } from '../config/seguimientoDb';

interface DatosIngreso {
  vehiculo_id: string;
  kilometraje?: number;
  nivel_gasolina?: string;
  motivo_visita?: string;
  checklist_inventario?: object;
  estado_carroceria?: object;
  observaciones_recepcion?: string;
}

export async function transaccionIngreso<T>(operacion: (db: PoolClient) => Promise<T>): Promise<T> {
  const db = await seguimientoDb().connect();
  try {
    await db.query('BEGIN');
    const resultado = await operacion(db);
    await db.query('COMMIT');
    return resultado;
  } catch (error) {
    await db.query('ROLLBACK');
    throw error;
  } finally {
    db.release();
  }
}

export async function crearIngresoTaller(
  db: PoolClient, empresaId: string, datos: DatosIngreso, chat?: { clienteId: string; autor: string }
) {
  const { vehiculo_id, kilometraje, nivel_gasolina, motivo_visita, checklist_inventario,
    estado_carroceria, observaciones_recepcion } = datos;
  // Los dos puntos de entrada toman el mismo bloqueo antes de buscar órdenes activas.
  const { rows: [vehiculo] } = await db.query<{ placa: string; cliente_id: string | null }>(
    'SELECT placa, cliente_id FROM taller_vehiculos WHERE empresa_id = $1 AND id = $2 FOR UPDATE', [empresaId, vehiculo_id]
  );
  if (!vehiculo) return { tipo: 'vehiculo_no_encontrado' } as const;
  if (chat && vehiculo.cliente_id !== chat.clienteId) return { tipo: 'vinculo_requerido' } as const;

  const { rows: [activo] } = await db.query<{ id: string; fecha_ingreso: Date }>(
    `SELECT id, fecha_ingreso FROM taller_ingresos WHERE empresa_id = $1 AND vehiculo_id = $2
     AND estado IN ('recepcion', 'diagnostico', 'cotizacion', 'esperando_aprobacion', 'en_reparacion')
     ORDER BY fecha_ingreso DESC LIMIT 1`, [empresaId, vehiculo_id]
  );
  if (activo) return { tipo: 'ingreso_activo', activo, placa: vehiculo.placa } as const;

  const { rows: [{ ingreso }] } = await db.query<{ ingreso: { id: string; estado: 'recepcion' } }>(
    `INSERT INTO taller_ingresos AS i (empresa_id, vehiculo_id, kilometraje, nivel_gasolina, motivo_visita,
       checklist_inventario, estado_carroceria, observaciones_recepcion, estado, estado_desde)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'recepcion', now()) RETURNING row_to_json(i) AS ingreso`,
    [empresaId, vehiculo_id, kilometraje, nivel_gasolina, motivo_visita, checklist_inventario || {},
      estado_carroceria || {}, observaciones_recepcion]
  );
  await db.query(
    `INSERT INTO taller_ingresos_bitacora (empresa_id, ingreso_id, tipo_evento, titulo, descripcion, metadata)
     VALUES ($1, $2, 'creacion', 'Vehículo Recibido en Taller', $3, $4)`,
    [empresaId, ingreso.id, `Motivo de visita: ${motivo_visita || 'No especificado'}`,
      { kilometraje, nivel_gasolina, motivo_visita, ...(chat && { origen: 'Chat web', autor: chat.autor }) }]
  );
  return { tipo: 'creado', ingreso, placa: vehiculo.placa } as const;
}
