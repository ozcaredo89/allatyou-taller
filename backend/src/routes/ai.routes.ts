import { confirmMulkiya, extractOcr, loadOcrShop, receiveOcrImage } from '../controllers/ocr.controller';
import { Router } from 'express';
import { answerChat, checkInChat, closeChat, escalateChat, inspectChat, limitChatPolling, linkChat, listChats, lookupChatRecords, pollChat, sendHumanChat, summarizeChats, takeChat } from '../controllers/chatSession.controller';
import {
  chatConAsistente,
  chatPublicoCotizacion,
  registrarLeadPublico,
  getConfigAI,
  updateConfigAI,
  getLeadsIA,
  updateEstadoLead,
  getUsageIA,
  justificarRepuesto,
  pulirNotaVoz,
} from '../controllers/ai.controller';
import { requireAuth, requireRole } from '../middlewares/auth.middleware';
import { turnstileGuard } from '../middlewares/turnstile.middleware';
import { distributedRateLimiter } from '../middlewares/distributedRateLimiter.middleware';
import { tenantGuard } from '../middlewares/tenantGuard.middleware';
import { budgetGuard } from '../middlewares/budgetGuard.middleware';

const router = Router();
router.post('/public/ocr/mulkiya', receiveOcrImage, turnstileGuard, distributedRateLimiter, tenantGuard, budgetGuard, extractOcr('mulkiya'));
router.post('/public/ocr/confirmar', turnstileGuard, distributedRateLimiter, tenantGuard, confirmMulkiya);
router.post('/ocr/factura', requireAuth, receiveOcrImage, loadOcrShop, distributedRateLimiter, budgetGuard, extractOcr('factura'));
router.get('/public/sesion/:token/mensajes', limitChatPolling, tenantGuard, pollChat);
router.post('/public/sesion/:token/escalar', turnstileGuard, distributedRateLimiter, tenantGuard, escalateChat);
router.post('/public/sesion/:token/mensajes', turnstileGuard, distributedRateLimiter, tenantGuard, sendHumanChat);
router.get('/admin/bandeja', requireAuth, listChats);
router.get('/admin/bandeja/resumen', requireAuth, summarizeChats);
router.get('/admin/bandeja/coincidencias', requireAuth, lookupChatRecords);
router.put('/admin/bandeja/:id/vinculo', requireAuth, linkChat);
router.post('/admin/bandeja/:id/ingreso', requireAuth, checkInChat);
router.get('/admin/bandeja/:id', requireAuth, inspectChat);
router.post('/admin/bandeja/:id/tomar', requireAuth, takeChat);
router.post('/admin/bandeja/:id/responder', requireAuth, answerChat);
router.post('/admin/bandeja/:id/cerrar', requireAuth, closeChat);

// ─── Rutas Privadas (Administrador Interno — requiere JWT) ────────────────────
router.post('/chat', requireAuth, requireRole('admin'), chatConAsistente);
router.post('/justificar-repuesto', requireAuth, distributedRateLimiter, justificarRepuesto);
router.post('/pulir-nota', requireAuth, pulirNotaVoz);

// ─── Rutas Públicas (Chatbot de Cotizaciones — sin JWT) ───────────────────────
// Pipeline de seguridad: Turnstile → Rate Limiter → Tenant Guard → Budget Guard → Controlador
router.post(
  '/public/chat',
  turnstileGuard,
  distributedRateLimiter,
  tenantGuard,
  budgetGuard,
  chatPublicoCotizacion
);

// Captura de leads (sin Turnstile propio — el flujo ya pasó por /public/chat)
router.post('/public/lead', distributedRateLimiter, registrarLeadPublico);

// ─── Rutas de Administración del Módulo IA (requiere JWT) ────────────────────
router.get('/admin/config', requireAuth, requireRole('admin'), getConfigAI);
router.put('/admin/config', requireAuth, requireRole('admin'), updateConfigAI);
router.get('/admin/leads', requireAuth, requireRole('admin'), getLeadsIA);
router.put('/admin/leads/:id', requireAuth, requireRole('admin'), updateEstadoLead);
router.get('/admin/usage', requireAuth, requireRole('admin'), getUsageIA);

export default router;
