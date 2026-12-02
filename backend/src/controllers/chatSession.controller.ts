import { NextFunction, Request, Response } from 'express';
import { seguimientoDb } from '../config/seguimientoDb';
import { createChatToken, hashChatToken } from '../services/chatSession.service';
import { crearIngresoTaller, transaccionIngreso } from '../services/crearIngresoTaller';

const notFound = { error: 'Servicio no disponible para este taller.' };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const pollCounts = new Map<string, number>();
let pollWindowEnds = 0;

export function limitChatPolling(req: Request, res: Response, next: NextFunction) {
  const now = Date.now();
  if (now >= pollWindowEnds) {
    pollCounts.clear();
    pollWindowEnds = now + 60_000;
  }
  const key = req.ip ?? req.socket.remoteAddress ?? 'unknown';
  const count = pollCounts.get(key) ?? 0;
  if (count >= 120 || (!count && pollCounts.size >= 10_000)) {
    res.set('Retry-After', String(Math.ceil((pollWindowEnds - now) / 1000))).sendStatus(429);
    return;
  }
  pollCounts.set(key, count + 1);
  next();
}

export function publicTenant(req: Request): string {
  return (req as Request & { tenantId: string }).tenantId;
}

export async function findChatSession(empresa: string, token: unknown) {
  const hash = hashChatToken(token);
  if (!hash) return undefined;
  const { rows } = await seguimientoDb().query(
    'SELECT id, estado, vehiculo FROM taller_chat_sesiones WHERE empresa_id = $1 AND token_hash = $2 AND expira_en > now()',
    [empresa, hash]
  );
  return rows[0];
}

export async function openChatSession(empresa: string) {
  const { token, hash } = createChatToken();
  const { rows } = await seguimientoDb().query(
    "INSERT INTO taller_chat_sesiones (empresa_id, token_hash, expira_en) VALUES ($1, $2, now() + interval '7 days') RETURNING id, estado",
    [empresa, hash]
  );
  return { token, session: rows[0] };
}

export async function writeChatMessage(empresa: string, session: string, author: 'cliente' | 'bot', text: string) {
  const result = await seguimientoDb().query(
    `INSERT INTO taller_chat_mensajes (empresa_id, sesion_id, autor, contenido)
     SELECT empresa_id, id, $3, $4 FROM taller_chat_sesiones
     WHERE empresa_id = $1 AND id = $2 AND expira_en > now() AND estado <> 'cerrado'
       AND ($3 <> 'bot' OR estado = 'bot') FOR SHARE`,
    [empresa, session, author, text.slice(0, 4000)]
  );
  return Boolean(result.rowCount);
}

export async function getChatMessages(empresa: string, session: string, after: string | null = null) {
  const { rows } = await seguimientoDb().query(
    `SELECT * FROM (SELECT id, autor, contenido, created_at FROM taller_chat_mensajes
      WHERE empresa_id = $1 AND sesion_id = $2 AND ($3::timestamptz IS NULL OR created_at >= $3)
      ORDER BY created_at DESC, id DESC LIMIT 500) AS recientes ORDER BY created_at, id`,
    [empresa, session, after]
  );
  return rows;
}

export const pollChat = async (req: Request, res: Response): Promise<void> => {
  try {
    const empresa = publicTenant(req);
    const session = await findChatSession(empresa, req.params.token);
    if (!session) { res.status(404).json(notFound); return; }
    const after = typeof req.query.desde === 'string' && Number.isFinite(Date.parse(req.query.desde))
      ? new Date(req.query.desde).toISOString() : null;
    res.set('Cache-Control', 'no-store');
    res.json({ estado: session.estado, mensajes: await getChatMessages(empresa, session.id, after) });
  } catch {
    res.sendStatus(503);
  }
};

export const listChats = async (req: Request, res: Response): Promise<void> => {
  try {
    const { rows } = await seguimientoDb().query(
      "SELECT id, estado, resumen, escalado_en, primera_respuesta_humana_en FROM taller_chat_sesiones WHERE empresa_id = $1 AND estado IN ('escalado', 'humano') ORDER BY escalado_en DESC LIMIT 100",
      [req.empresa_id]
    );
    res.json(rows);
  } catch { res.sendStatus(503); }
};

export const inspectChat = async (req: Request, res: Response): Promise<void> => {
  const id = String(req.params.id);
  if (!uuid.test(id)) { res.sendStatus(404); return; }
  try {
    const { rows } = await seguimientoDb().query(
      `SELECT s.id, s.estado, s.resumen, s.contacto, s.vehiculo, s.cliente_id, s.vehiculo_id, s.ingreso_id,
         v.placa AS placa_vinculada
       FROM taller_chat_sesiones s LEFT JOIN taller_vehiculos v ON v.empresa_id = s.empresa_id AND v.id = s.vehiculo_id
       WHERE s.empresa_id = $1 AND s.id = $2`,
      [req.empresa_id, id]
    );
    if (!rows.length) { res.sendStatus(404); return; }
    res.json({ ...rows[0], mensajes: await getChatMessages(req.empresa_id!, id) });
  } catch { res.sendStatus(503); }
};

export const checkInChat = async (req: Request, res: Response): Promise<void> => {
  if (req.user?.rol === 'compras') { res.sendStatus(403); return; }
  const id = String(req.params.id);
  if (!uuid.test(id)) { res.sendStatus(404); return; }
  const { motivo_visita, kilometraje, nivel_gasolina, idempotency_key } = req.body ?? {};
  const motivo = typeof motivo_visita === 'string' ? motivo_visita.trim() : '';
  if (!motivo || typeof idempotency_key !== 'string' || !uuid.test(idempotency_key) ||
      (kilometraje !== undefined && (!Number.isInteger(kilometraje) || kilometraje < 0 || kilometraje > 2147483647)) ||
      (nivel_gasolina !== undefined && !['Reserva', '1/4', '1/2', '3/4', 'Lleno'].includes(nivel_gasolina))) {
    res.status(400).json({ error: 'datos_invalidos' });
    return;
  }
  const empresa = req.empresa_id!;
  try {
    const result = await transaccionIngreso(async db => {
      // La sesión es la unidad de idempotencia, incluso entre claves o asesores distintos.
      const { rows: [session] } = await db.query(
        'SELECT cliente_id, vehiculo_id, ingreso_id, estado FROM taller_chat_sesiones WHERE empresa_id = $1 AND id = $2 FOR UPDATE',
        [empresa, id]
      );
      if (!session) return { status: 404, body: notFound };
      if (session.ingreso_id) {
        const { rows: [ingreso] } = await db.query(
          'SELECT estado FROM taller_ingresos WHERE empresa_id = $1 AND id = $2', [empresa, session.ingreso_id]
        );
        return ingreso ? { status: 200, body: { ingreso_id: session.ingreso_id, estado: ingreso.estado } }
          : { status: 404, body: notFound };
      }
      if (!session.cliente_id || !session.vehiculo_id) {
        return { status: 409, body: { error: 'vinculo_requerido' } };
      }
      const { rowCount: clienteEncontrado } = await db.query(
        'SELECT 1 FROM taller_clientes WHERE empresa_id = $1 AND id = $2', [empresa, session.cliente_id]
      );
      if (!clienteEncontrado) return { status: 404, body: notFound };
      if (!['escalado', 'humano'].includes(session.estado)) return { status: 409, body: { error: 'sesion_no_disponible' } };
      const result = await crearIngresoTaller(db, empresa, {
        vehiculo_id: session.vehiculo_id, kilometraje, nivel_gasolina, motivo_visita: motivo,
      }, { clienteId: session.cliente_id, autor: req.user_email! });
      if (result.tipo === 'vehiculo_no_encontrado') return { status: 404, body: notFound };
      if (result.tipo === 'vinculo_requerido') return { status: 409, body: { error: 'vinculo_requerido' } };
      if (result.tipo === 'ingreso_activo') {
        return { status: 409, body: { error: 'ingreso_activo', ingreso_id: result.activo.id } };
      }
      const { rows: [taller] } = await db.query('SELECT locale FROM taller_empresas WHERE id = $1', [empresa]);
      const mensaje = taller?.locale === 'en-AE'
        ? `Your vehicle ${result.placa} has been checked in. We'll keep you posted on its progress.`
        : `Registramos el ingreso de tu vehículo ${result.placa}. Te avisaremos cuando avance.`;
      await db.query('UPDATE taller_chat_sesiones SET ingreso_id = $3 WHERE empresa_id = $1 AND id = $2',
        [empresa, id, result.ingreso.id]);
      const confirmacion = await db.query('SELECT * FROM taller_chat_responder($1, $2, $3)', [empresa, id, mensaje]);
      if (!confirmacion.rowCount) throw new Error('No se pudo registrar el mensaje de ingreso.');
      return { status: 201, body: { ingreso_id: result.ingreso.id, estado: result.ingreso.estado } };
    });
    res.status(result.status).json(result.body);
  } catch (error) {
    console.error('[checkInChat]', error);
    res.sendStatus(503);
  }
};

export const answerChat = async (req: Request, res: Response): Promise<void> => {
  const id = String(req.params.id);
  if (!uuid.test(id)) { res.sendStatus(404); return; }
  const text = typeof req.body?.contenido === 'string' ? req.body.contenido.trim() : '';
  if (!text || text.length > 4000) { res.sendStatus(400); return; }
  try {
    const { rows } = await seguimientoDb().query('SELECT * FROM taller_chat_responder($1, $2, $3)', [req.empresa_id, id, text]);
    if (!rows.length) { res.sendStatus(404); return; }
    const { id: messageId, autor, contenido, created_at } = rows[0];
    res.status(201).json({ id: messageId, autor, contenido, created_at });
  } catch { res.sendStatus(503); }
};

export const closeChat = async (req: Request, res: Response): Promise<void> => {
  const id = String(req.params.id);
  if (!uuid.test(id)) { res.sendStatus(404); return; }
  try {
    const result = await seguimientoDb().query(
      "UPDATE taller_chat_sesiones SET estado = 'cerrado' WHERE empresa_id = $1 AND id = $2 AND estado IN ('escalado', 'humano')",
      [req.empresa_id, id]
    );
    res.sendStatus(result.rowCount ? 204 : 404);
  } catch { res.sendStatus(503); }
};
export async function markChatEscalated(empresa: string, sessionId: string) {
    const { rows } = await seguimientoDb().query(
      `UPDATE taller_chat_sesiones SET estado = 'escalado', escalado_en = now(),
         resumen = coalesce((SELECT left(string_agg(contenido, ' · ' ORDER BY created_at), 500)
           FROM (SELECT contenido, created_at FROM taller_chat_mensajes
             WHERE empresa_id = $1 AND sesion_id = $2 AND autor = 'cliente'
             ORDER BY created_at DESC LIMIT 3) AS recientes), '')
       WHERE empresa_id = $1 AND id = $2 AND estado = 'bot' AND expira_en > now()
       RETURNING estado`,
      [empresa, sessionId]
    );
    return rows[0]?.estado;
}

export const escalateChat = async (req: Request, res: Response): Promise<void> => {
  try {
    const empresa = publicTenant(req);
    const session = await findChatSession(empresa, req.params.token);
    if (!session || session.estado === 'cerrado') { res.status(404).json(notFound); return; }
    const state = await markChatEscalated(empresa, session.id);
    res.json({ estado: state ?? (await findChatSession(empresa, req.params.token))?.estado });
  } catch { res.sendStatus(503); }
};

export const sendHumanChat = async (req: Request, res: Response): Promise<void> => {
  try {
    const text = typeof req.body?.contenido === 'string' ? req.body.contenido.trim() : '';
    if (!text || text.length > 500) { res.sendStatus(400); return; }
    const hash = hashChatToken(req.params.token);
    if (!hash) { res.status(404).json(notFound); return; }
    const result = await seguimientoDb().query(
      `INSERT INTO taller_chat_mensajes (empresa_id, sesion_id, autor, contenido)
       SELECT empresa_id, id, 'cliente', $3 FROM taller_chat_sesiones
       WHERE empresa_id = $1 AND token_hash = $2 AND expira_en > now() AND estado IN ('escalado', 'humano') FOR SHARE`,
      [publicTenant(req), hash, text]
    );
    if (!result.rowCount) { res.status(404).json(notFound); return; }
    res.sendStatus(202);
  } catch { res.sendStatus(503); }
};
export async function saveChatContact(empresa: string, token: unknown, contact: object, vehicle: object) {
  const hash = hashChatToken(token);
  if (!hash) return;
  await seguimientoDb().query(
    'UPDATE taller_chat_sesiones SET contacto = $3, vehiculo = vehiculo || $4::jsonb WHERE empresa_id = $1 AND token_hash = $2 AND expira_en > now()',
    [empresa, hash, contact, vehicle]
  );
}

export const lookupChatRecords = async (req: Request, res: Response): Promise<void> => {
  const { vin, placa, telefono } = req.query;
  try {
    const db = seguimientoDb();
    const [vehicles, clients] = await Promise.all([
      db.query(
        `SELECT id, placa, marca, linea, modelo_anio, cliente_id
         FROM taller_vehiculos v WHERE empresa_id = $1 AND
           (($2::text IS NOT NULL AND upper(placa) = upper($2)) OR
            ($3::text IS NOT NULL AND vin = upper($3)))
         LIMIT 15`,
        [req.empresa_id, typeof placa === 'string' ? placa.trim() : null, typeof vin === 'string' ? vin.trim() : null]
      ),
      db.query(
        `SELECT id, nombre_completo, telefono FROM taller_clientes WHERE empresa_id = $1
          AND $2::text IS NOT NULL AND regexp_replace(telefono, '[^0-9]', '', 'g') = $2 LIMIT 15`,
        [req.empresa_id, typeof telefono === 'string' && /\d/.test(telefono) ? telefono.replace(/\D/g, '') : null]
      ),
    ]);
    res.json({ vehiculos: vehicles.rows, clientes: clients.rows });
  } catch { res.sendStatus(503); }
};

export const linkChat = async (req: Request, res: Response): Promise<void> => {
  const id = String(req.params.id);
  if (!uuid.test(id)) { res.sendStatus(404); return; }
  const { cliente_id, vehiculo_id } = req.body ?? {};
  if ((cliente_id !== null && !uuid.test(String(cliente_id))) ||
      (vehiculo_id !== null && !uuid.test(String(vehiculo_id)))) { res.sendStatus(400); return; }
  try {
    const result = await seguimientoDb().query(
      `UPDATE taller_chat_sesiones SET cliente_id = $3, vehiculo_id = $4
       WHERE empresa_id = $1 AND id = $2
         AND ($3::uuid IS NULL OR EXISTS (SELECT 1 FROM taller_clientes WHERE empresa_id = $1 AND id = $3))
         AND ($4::uuid IS NULL OR EXISTS (
           SELECT 1 FROM taller_vehiculos WHERE empresa_id = $1 AND id = $4 AND ($3::uuid IS NULL OR cliente_id = $3)
         ))`,
      [req.empresa_id, id, cliente_id, vehiculo_id]
    );
    res.sendStatus(result.rowCount ? 204 : 404);
  } catch { res.sendStatus(503); }
};
