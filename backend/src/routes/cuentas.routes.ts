import { Router } from 'express';
import { anularMovimiento, editarInicio, guardarCuenta, inicio, listarCuentas, listarMovimientos, opciones, porCobrar, registrarMovimiento } from '../controllers/cuentas.controller';
import { requireAuth, requireRole } from '../middlewares/auth.middleware';

export const cuentasRoutes = Router();
cuentasRoutes.use(requireAuth);
cuentasRoutes.get('/opciones', opciones);
cuentasRoutes.use(requireRole('admin'));
cuentasRoutes.get('/', listarCuentas());
cuentasRoutes.get('/saldos', listarCuentas(true));
cuentasRoutes.get('/inicio', inicio);
cuentasRoutes.put('/inicio', editarInicio);
cuentasRoutes.get('/por-cobrar', porCobrar);
cuentasRoutes.post('/', guardarCuenta());
cuentasRoutes.put('/:id', guardarCuenta());
cuentasRoutes.patch('/:id/archivar', guardarCuenta(true));

export const movimientosRoutes = Router();
movimientosRoutes.use(requireAuth, requireRole('admin'));
movimientosRoutes.get('/', listarMovimientos);
movimientosRoutes.post('/', registrarMovimiento());
movimientosRoutes.post('/transferencia', registrarMovimiento(true));
movimientosRoutes.post('/:id/anular', anularMovimiento);
