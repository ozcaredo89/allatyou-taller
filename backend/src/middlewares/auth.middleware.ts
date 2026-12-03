import { comprasCanAccess } from '../utils/comprasPermisos';
import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { supabase } from '../config/supabase';
import { generateDeviceFingerprint } from '../utils/device';

// Extend Express Request object
declare module 'express-serve-static-core' {
  interface Request {
    empresa_id?: string;
    user_email?: string;
    user?: { id: string; rol: 'admin' | 'tecnico' | 'compras' };
  }
}

import { JWT_SECRET } from '../config/jwt';

export const requireAuth = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Autorización requerida. Token faltante.' });
      return;
    }

    const token = authHeader.split(' ')[1];
    const decoded = jwt.verify(token, JWT_SECRET) as { empresa_id: string, email: string, device_id?: string, user_id?: string, rol?: 'admin' | 'tecnico' | 'compras' | 'miembro' };
    
    const needsExpenseOwner = req.query?.mios === 'true' ||
      (req.method === 'POST' && req.originalUrl.split('?')[0].replace(/\/+$/, '') === '/api/gastos' && req.body?.idempotency_key !== undefined);
    const partes = req.originalUrl?.split('?')[0].split('/') ?? [];
    const necesitaPerfilCaja = ['cuentas', 'movimientos', 'recorridos'].includes(partes[2]) ||
      (partes[2] === 'inventario' && partes[5] === 'anular') ||
      (partes[2] === 'ingresos' && req.method === 'PUT' && Boolean(req.body?.estado));
    const necesitaAsesor = req.method === 'POST' && partes[2] === 'ai' && partes[3] === 'admin'
      && partes[4] === 'bandeja' && ['tomar', 'responder', 'ingreso'].includes(partes[6]);
    if (decoded.user_id || necesitaAsesor || decoded.rol === 'compras' || needsExpenseOwner || necesitaPerfilCaja) {
      let membership = supabase.from('taller_empresas_correos').select('id, rol')
        .eq('empresa_id', decoded.empresa_id).eq('email', decoded.email).eq('is_verified', true);
      if (decoded.user_id) membership = membership.eq('id', decoded.user_id);
      const { data, error } = await membership.maybeSingle();
      if (error) { res.sendStatus(503); return; }
      if (!data) { res.sendStatus(403); return; }
      const role = data.rol === 'compras' || data.rol === 'tecnico' ? data.rol : 'admin';
      if (role === 'compras' && !comprasCanAccess(req.method, req.originalUrl)) { res.sendStatus(403); return; }
      req.user = { id: data.id, rol: role };
    }
    // Si el token incluye un device_id, requiere validación estricta
    if (decoded.device_id) {
      // 1. Re-calcular fingerprint
      const currentFingerprint = generateDeviceFingerprint(req);
      
      // 2. Verificar estado en base de datos
      const { data: device, error } = await supabase
        .from('taller_dispositivos_autorizados')
        .select('fingerprint_hash, is_active, expires_at')
        .eq('id', decoded.device_id)
        .eq('empresa_id', decoded.empresa_id)
        .single();
        
      if (error || !device) {
        res.status(401).json({ error: 'Sesión no encontrada o revocada.' });
        return;
      }
      
      if (!device.is_active) {
        res.status(401).json({ error: 'Esta sesión ha sido revocada remotamente.' });
        return;
      }
      
      if (new Date(device.expires_at) < new Date()) {
        res.status(401).json({ error: 'La sesión persistente ha expirado.' });
        return;
      }
      
      // 3. Verificar robo de token (Token Hijacking)
      if (device.fingerprint_hash !== currentFingerprint) {
        console.warn(`[Seguridad] Intento de uso de token robado detectado. Device ID: ${decoded.device_id}`);
        // Opcional: Podríamos revocarlo aquí mismo automáticamente por seguridad
        // await supabase.from('taller_dispositivos_autorizados').update({ is_active: false }).eq('id', decoded.device_id);
        res.status(403).json({ error: 'Brecha de seguridad detectada: Entorno no coincide. Inicia sesión nuevamente.' });
        return;
      }
      
      // Actualización asíncrona de last_used_at (no esperamos a que termine)
      supabase.from('taller_dispositivos_autorizados')
        .update({ last_used_at: new Date().toISOString() })
        .eq('id', decoded.device_id)
        .eq('empresa_id', decoded.empresa_id)
        .then(({ error }) => {
          if (error) console.error('Error updating device last_used_at', error);
        });
    }

    req.empresa_id = decoded.empresa_id;
    req.user_email = decoded.email;

    next();
  } catch (error) {
    res.status(403).json({ error: 'Token inválido o expirado.' });
  }
};

// Usuarios de soporte: pueden operar sobre cualquier taller en rutas que lo permitan explícitamente.
// Configurable con SUPPORT_EMAILS (lista separada por comas).
const SUPPORT_EMAILS = (process.env.SUPPORT_EMAILS || 'oscar.hv89@gmail.com')
  .split(',')
  .map(e => e.trim().toLowerCase())
  .filter(Boolean);

export const isSupportUser = (req: Request): boolean =>
  !!req.user_email && SUPPORT_EMAILS.includes(req.user_email.trim().toLowerCase());


export function requireRole(role: 'admin') {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    if (!req.empresa_id || !req.user_email || (req.user && req.user.rol !== role)) {
      res.sendStatus(403);
      return;
    }
    try {
      const { data, error } = await supabase.from('taller_empresas_correos').select('id')
        .eq('empresa_id', req.empresa_id).eq('email', req.user_email)
        .eq('rol', role).eq('is_verified', true).maybeSingle();
      if (error) { res.sendStatus(503); return; }
      if (!data || (req.user && req.user.id !== data.id)) { res.sendStatus(403); return; }
      req.user = { id: data.id, rol: role };
      next();
    } catch { res.sendStatus(503); }
  };
}
