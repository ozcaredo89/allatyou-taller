import { NextFunction, Request, Response } from 'express';
import multer from 'multer';
import { supabase } from '../config/supabase';
import { seguimientoDb } from '../config/seguimientoDb';
import { createOcrAdapter, MAX_OCR_IMAGE_BYTES, parseOcrResult, validOcrImage } from '../services/ocr.adapter';
import { decodeVin } from '../services/vinDecoder.service';
import { findChatSession, publicTenant } from './chatSession.controller';
import { logearIntento } from '../middlewares/utils/logearIntento';

export const OCR_NOTICE_VERSION = '2026-11-29';
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_OCR_IMAGE_BYTES, fields: 5, files: 1 } });

export function receiveOcrImage(req: Request, res: Response, next: NextFunction) {
  upload.single('imagen')(req, res, error => {
    if (error) { res.sendStatus(error.code === 'LIMIT_FILE_SIZE' ? 413 : 400); return; }
    if (!req.file || !validOcrImage(req.file)) { res.sendStatus(415); return; }
    next();
  });
}

export async function loadOcrShop(req: Request, res: Response, next: NextFunction) {
  try {
    const { data, error } = await supabase.from('taller_empresas')
      .select('slug, config_ai').eq('id', req.empresa_id).single();
    if (error || !data?.config_ai?.activo) { res.sendStatus(503); return; }
    req.body.empresa_slug = data.slug;
    (req as Request & { empresaConfigAI: object }).empresaConfigAI = data.config_ai;
    req.query.empresa_slug = data.slug;
    next();
  } catch { res.sendStatus(503); }
}

export const extractOcr = (type: 'mulkiya' | 'factura') => async (req: Request, res: Response): Promise<void> => {
  const empresaSlug = String(req.body.empresa_slug ?? '');
  const ipHash = (req as Request & { ipHash?: string }).ipHash ?? 'unknown';
  try {
    if (type === 'mulkiya') {
      if (req.body.aviso_version !== OCR_NOTICE_VERSION) { res.sendStatus(400); return; }
      const empresa = publicTenant(req);
      const { data: matched } = await supabase.from('taller_empresas').select('id')
        .eq('id', empresa).eq('slug', empresaSlug).maybeSingle();
      if (!matched || !await findChatSession(empresa, req.body.sesion_token)) { res.sendStatus(404); return; }
    }

    const result = await createOcrAdapter().extraer(type, req.file!);
    const { error } = await supabase.rpc('acumular_costo_diario', {
      p_proveedor: 'gemini',
      p_empresa_slug: empresaSlug,
      p_costo: result.cost,
      p_tokens_in: result.tokensIn,
      p_tokens_out: result.tokensOut,
    });
    if (error) throw error;
    logearIntento({ empresaSlug, ipHash, motivo: 'ocr_gemini', fueBloqueado: false });
    res.set('Cache-Control', 'no-store').json(parseOcrResult(type, result.raw));
  } catch {
    logearIntento({ empresaSlug, ipHash, motivo: 'ocr_fallo' });
    res.sendStatus(503);
  }
};

const vehicleFields = ['vin', 'marca', 'linea', 'modelo', 'motor', 'placa_emirato', 'placa_codigo', 'placa_numero'] as const;
export const confirmMulkiya = async (req: Request, res: Response): Promise<void> => {
  try {
    const { campos, sesion_token: token, aviso_version: version } = req.body ?? {};
    if (version !== OCR_NOTICE_VERSION || !campos || typeof campos !== 'object') { res.sendStatus(400); return; }
    const empresa = publicTenant(req);
    const session = await findChatSession(empresa, token);
    if (!session || session.estado === 'cerrado') { res.sendStatus(404); return; }
    const vehicle = Object.fromEntries(vehicleFields.map(field => [
      field, typeof campos[field] === 'string' ? campos[field].trim().slice(0, 160) : '',
    ]));
    vehicle.vin = vehicle.vin.toUpperCase().replace(/\s/g, '');
    if (vehicle.vin && !/^[A-HJ-NPR-Z0-9]{17}$/.test(vehicle.vin)) { res.sendStatus(422); return; }

    const db = seguimientoDb();
    if (vehicle.vin) {
      const { rows } = await db.query(
        'SELECT marca, linea, modelo_anio FROM taller_vehiculos WHERE empresa_id = $1 AND vin = $2 LIMIT 2',
        [empresa, vehicle.vin]
      );
      const match: Partial<Record<'marca' | 'linea' | 'modelo' | 'motor', string | number>> = rows.length === 1
        ? { marca: rows[0].marca, linea: rows[0].linea, modelo: rows[0].modelo_anio }
        : await decodeVin(vehicle.vin);
      for (const key of ['marca', 'linea', 'modelo', 'motor'] as const) {
        if (!vehicle[key] && match[key]) vehicle[key] = String(match[key]);
      }
    }

    const placa = [vehicle.placa_emirato, vehicle.placa_codigo, vehicle.placa_numero]
      .filter(Boolean).join('-').toUpperCase().replace(/\s+/g, '-');
    const missing = vehicleFields.filter(field => ['vin', 'marca', 'linea', 'modelo'].includes(field) && !vehicle[field]);
    const value = { ...vehicle, placa, aviso_version: version, confirmado: missing.length === 0 };
    const result = await db.query(
      "UPDATE taller_chat_sesiones SET vehiculo = vehiculo || $3::jsonb WHERE empresa_id = $1 AND id = $2 AND expira_en > now() AND estado <> 'cerrado'",
      [empresa, session.id, value]
    );
    if (!result.rowCount) { res.sendStatus(404); return; }
    res.json({ campos: vehicle, faltantes: missing });
  } catch { res.sendStatus(503); }
};
