import { Router } from 'express';
import { 
  getEmpresas, requestOtp, verifyOtp, registro, getEmpresaConfig, updateEmpresaConfig, loginWithPassword, 
  forgotPassword, resetPassword,
  getEquipo, crearMiembroEquipo, aprobarMiembro,
  getDispositivos, revocarDispositivo, logout
} from '../controllers/auth.controller';
import { tenantGuard } from '../middlewares/tenantGuard.middleware';
import { distributedRateLimiter } from '../middlewares/distributedRateLimiter.middleware';
import { requireAuth } from '../middlewares/auth.middleware';

import { getRegional, getPublicRegional, putRegional } from '../controllers/regional.controller';

const router = Router();
router.get('/regional', requireAuth, getRegional);
router.put('/regional', requireAuth, putRegional);
router.get('/regional/public/:slug', distributedRateLimiter, tenantGuard, getPublicRegional);

router.get('/empresas', getEmpresas);
router.get('/empresa/config', requireAuth, getEmpresaConfig);
router.patch('/empresa/config', requireAuth, updateEmpresaConfig);
router.get('/empresas/:id/config', requireAuth, getEmpresaConfig); // :id = taller de la sesión o soporte
router.patch('/empresas/:id/config', requireAuth, updateEmpresaConfig); // :id = taller de la sesión o soporte
router.post('/request-otp', requestOtp);
router.post('/verify-otp', verifyOtp);
router.post('/registro', registro);
router.post('/login-password', loginWithPassword);
router.post('/forgot-password', forgotPassword);
router.post('/reset-password', resetPassword);
router.post('/logout', logout); // opcionalmente podría requerir auth pero mejor dejarlo abierto para limpiar siempre

// Equipo (protegidos)
router.get('/equipo', requireAuth, getEquipo);
router.post('/equipo', requireAuth, crearMiembroEquipo);
router.patch('/equipo/:id/aprobar', requireAuth, aprobarMiembro);

// Dispositivos (protegidos)
router.get('/dispositivos', requireAuth, getDispositivos);
router.delete('/dispositivos/:id', requireAuth, revocarDispositivo);

export default router;
