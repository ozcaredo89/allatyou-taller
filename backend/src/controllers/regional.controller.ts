import { Request, Response } from 'express';
import { supabase } from '../config/supabase';
import { TallerTimezone } from '../utils/dateUtils';

const columns = 'timezone, locale, moneda';
export const regionalDefaults = { timezone: 'America/Bogota', locale: 'es-CO', moneda: 'COP' } as const;
const monetaryTables = ['taller_ingresos', 'taller_gastos', 'taller_inventario_items', 'taller_inventario_movimientos', 'taller_precios_items_entregados'];

export async function getTallerTimezone(empresaId: string): Promise<TallerTimezone> {
  const { data, error } = await supabase.from('taller_empresas').select('timezone').eq('id', empresaId).single();
  if (error) throw error;
  return data.timezone === 'Asia/Dubai' ? 'Asia/Dubai' : regionalDefaults.timezone;
}

export function parseRegional(input: unknown) {
  if (!input || typeof input !== 'object') return null;
  const { timezone, locale, moneda } = input as Record<string, unknown>;
  if ((timezone !== 'America/Bogota' && timezone !== 'Asia/Dubai') ||
      (locale !== 'es-CO' && locale !== 'en-AE') ||
      (moneda !== 'COP' && moneda !== 'AED')) return null;
  return { timezone, locale, moneda };
}

export const getRegional = async (req: Request, res: Response): Promise<void> => {
  const { data, error } = await supabase.from('taller_empresas').select(columns).eq('id', req.empresa_id).single();
  if (error) { res.sendStatus(500); return; }
  res.json(data);
};

export const getPublicRegional = async (req: Request, res: Response): Promise<void> => {
  const { data, error } = await supabase.from('taller_empresas').select(columns).eq('id', (req as Request & { tenantId: string }).tenantId).maybeSingle();
  if (error) { res.sendStatus(500); return; }
  if (!data) { res.sendStatus(404); return; }
  res.json(data);
};

export const putRegional = async (req: Request, res: Response): Promise<void> => {
  const regional = parseRegional(req.body);
  if (!regional) { res.sendStatus(400); return; }

  const { data: admin, error: adminError } = await supabase.from('taller_empresas_correos')
    .select('email').eq('empresa_id', req.empresa_id).eq('email', req.user_email).eq('is_verified', true).maybeSingle();
  if (adminError) { res.sendStatus(500); return; }
  if (!admin) { res.sendStatus(403); return; }

  const { data: current, error: readError } = await supabase.from('taller_empresas')
    .select('moneda').eq('id', req.empresa_id).single();
  if (readError) { res.sendStatus(500); return; }

  if (regional.moneda !== current.moneda) {
    const results = await Promise.all(monetaryTables.map(table =>
      supabase.from(table).select('empresa_id').eq('empresa_id', req.empresa_id).limit(1)
    ));
    if (results.some(result => result.error)) { res.sendStatus(500); return; }
    if (results.some(result => result.data?.length)) {
      res.status(409).json({ error: 'El taller ya tiene registros monetarios.' });
      return;
    }
  }
  const { data, error } = await supabase.from('taller_empresas').update(regional)
    .eq('id', req.empresa_id).eq('moneda', current.moneda).select(columns).maybeSingle();
  if (error) { res.sendStatus(500); return; }
  if (!data) { res.sendStatus(409); return; }
  res.json(data);
};
