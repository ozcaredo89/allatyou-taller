import { Router } from 'express';
import { anularMovimiento, convertirRepuestoAAceite, desactivarItem, eliminarHerramienta, guardarHerramienta, guardarItem, listarDescuentosPendientes, listarHerramientas, listarItems, listarMovimientos, manejarErrorInventario, registrarMovimiento, resumirVentasMostradorHoy, resumenAceites, sugerenciaAceite } from '../controllers/inventario.controller';
import { requireAuth, requireRole } from '../middlewares/auth.middleware';

const router = Router();
router.use(requireAuth);
router.get('/aceites/sugerencia', sugerenciaAceite);
router.get('/aceites/resumen', resumenAceites);
router.get('/ventas/hoy', requireRole('admin'), resumirVentasMostradorHoy);
router.get('/pendientes', listarDescuentosPendientes);
router.get('/items', listarItems);
router.post('/items', guardarItem);
router.put('/items/:id', guardarItem);
router.post('/items/:id/convertir-aceite', convertirRepuestoAAceite);
router.delete('/items/:id', desactivarItem);
router.get('/movimientos', listarMovimientos);
router.post('/movimientos', registrarMovimiento);
router.post('/movimientos/:id/anular', anularMovimiento);
router.get('/herramientas', listarHerramientas);
router.post('/herramientas', guardarHerramienta);
router.put('/herramientas/:id', guardarHerramienta);
router.delete('/herramientas/:id', eliminarHerramienta);

router.use(manejarErrorInventario);

export default router;
