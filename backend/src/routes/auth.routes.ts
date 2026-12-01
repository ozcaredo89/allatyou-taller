import { Router, type RequestHandler } from 'express';
import { 
  getEmpresas, requestOtp, verifyOtp, registro, getEmpresaConfig, updateEmpresaConfig, loginWithPassword, 
  forgotPassword, resetPassword,
  cambiarRolMiembro, getEquipo, crearMiembroEquipo, aprobarMiembro,
  getDispositivos, revocarDispositivo, logout
} from '../controllers/auth.controller';
import { tenantGuard } from '../middlewares/tenantGuard.middleware';
import { distributedRateLimiter } from '../middlewares/distributedRateLimiter.middleware';
import { requireAuth, requireRole } from '../middlewares/auth.middleware';

import { getRegional, getPublicRegional, putRegional } from '../controllers/regional.controller';

const router = Router();
const otpAttempts = new Map<string, number>();
let otpWindowEnds = 0;
const limitOtp: RequestHandler = (req, res, next) => {
  const now = Date.now();
  if (now >= otpWindowEnds) {
    otpAttempts.clear();
    otpWindowEnds = now + 60_000;
  }
  const ip = req.ip ?? req.socket.remoteAddress ?? 'unknown';
  const count = otpAttempts.get(ip) ?? 0;
  if (count >= 12 || (!count && otpAttempts.size >= 10_000)) {
    res.sendStatus(429);
    return;
  }
  otpAttempts.set(ip, count + 1);
  next();
};
router.get('/regional', requireAuth, getRegional);
router.put('/regional', requireAuth, requireRole('admin'), putRegional);
router.get('/regional/public/:slug', distributedRateLimiter, tenantGuard, getPublicRegional);

router.get('/empresas', getEmpresas);
router.get('/empresa/config', requireAuth, getEmpresaConfig);
router.patch('/empresa/config', requireAuth, requireRole('admin'), updateEmpresaConfig);
router.get('/empresas/:id/config', requireAuth, getEmpresaConfig); // :id = taller de la sesión o soporte
router.patch('/empresas/:id/config', requireAuth, requireRole('admin'), updateEmpresaConfig); // :id = taller de la sesión o soporte
router.post('/request-otp', limitOtp, requestOtp);
router.post('/verify-otp', limitOtp, verifyOtp);
router.post('/registro', registro);
router.post('/login-password', loginWithPassword);
router.post('/forgot-password', forgotPassword);
router.post('/reset-password', resetPassword);
router.post('/logout', logout); // opcionalmente podría requerir auth pero mejor dejarlo abierto para limpiar siempre

// Equipo (protegidos)
router.get('/equipo', requireAuth, requireRole('admin'), getEquipo);
router.post('/equipo', requireAuth, requireRole('admin'), crearMiembroEquipo);
router.patch('/equipo/:id/aprobar', requireAuth, requireRole('admin'), aprobarMiembro);

// Dispositivos (protegidos)
router.patch('/equipo/:id/rol', requireAuth, requireRole('admin'), cambiarRolMiembro);
router.get('/dispositivos', requireAuth, getDispositivos);
router.delete('/dispositivos/:id', requireAuth, revocarDispositivo);

export default router;
