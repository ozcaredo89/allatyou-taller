import { Router } from 'express';
import {
  getRetencionProspectos,
  getResenasPendientes,
  getResenasStats,
  marcarResenaIntentado,
  confirmarResena,
  deshacerResena,
  descartarResena,
  bulkDescartarResenas,
  getCrmConfig,
  updateCrmConfig,
  toggleNoContactar,
} from '../controllers/crm.controller';
import { requireAuth, requireRole } from '../middlewares/auth.middleware';

import {
  aprobarCampana, guardarCampana, listarCampanas, marcarEnviadoCampana,
  redactarCampana, sugerenciasCampanas, verCampana, vistaPreviaCampana,
} from '../controllers/campanas.controller';

const router = Router();
const campanas = Router();
campanas.use(requireAuth, requireRole('admin'));
campanas.get('/sugerencias', sugerenciasCampanas);
campanas.post('/segmento/vista-previa', vistaPreviaCampana);
campanas.post('/borrador', redactarCampana);
campanas.get('/', listarCampanas);
campanas.post('/', guardarCampana);
campanas.get('/:id', verCampana);
campanas.post('/:id/aprobar', aprobarCampana);
campanas.post('/:id/destinatarios/:clienteId/enviado', marcarEnviadoCampana);
router.use('/campanas', campanas);

// Retención predictiva
router.get('/retencion', requireAuth, getRetencionProspectos);

// Reseñas de Google
router.get('/resenas', requireAuth, getResenasPendientes);
router.get('/resenas/stats', requireAuth, getResenasStats);
router.post('/resenas/bulk-descartar', requireAuth, bulkDescartarResenas);
router.post('/resenas/:id/intentar', requireAuth, marcarResenaIntentado);
router.post('/resenas/:id/confirmar', requireAuth, confirmarResena);
router.post('/resenas/:id/deshacer', requireAuth, deshacerResena);
router.post('/resenas/:id/descartar', requireAuth, descartarResena);

// Configuración CRM
router.get('/config', requireAuth, getCrmConfig);
router.put('/config', requireAuth, updateCrmConfig);

// No contactar (Ley 1581)
router.patch('/clientes/:clienteId/no-contactar', requireAuth, toggleNoContactar);

export default router;
