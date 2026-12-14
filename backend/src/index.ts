import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import clientesRoutes from './routes/clientes.routes';
import vehiculosRoutes from './routes/vehiculos.routes';
import ingresosRoutes from './routes/ingresos.routes';
import { seguimientoInterno, seguimientoPublico } from './routes/seguimientoCliente.routes';
import marcasRoutes from './routes/marcas.routes';
import uploadRoutes from './routes/upload.routes';
import kioscoRoutes from './routes/kiosco.routes';
import tecnicosRoutes from './routes/tecnicos.routes';
import liquidacionesRoutes from './routes/liquidaciones.routes';
import crmRoutes from './routes/crm.routes';
import blogRoutes from './routes/blog.routes';
import aiRoutes from './routes/ai.routes';
import { cuentasRoutes, movimientosRoutes } from './routes/cuentas.routes';
import recorridosRoutes from './routes/recorridos.routes';
import inventarioRoutes from './routes/inventario.routes';
import gastosRoutes from './routes/gastos.routes';
import preciosRoutes from './routes/precios.routes';
import integracionesRoutes from './routes/integraciones.routes';
import { ocultarErroresInternos } from './middlewares/ocultarErroresInternos';
import { verificarMigraciones, EstadoMigraciones } from './lib/migraciones';
dotenv.config();

const app = express();
const port = process.env.PORT || 3001;

// Confiar en el proxy de Railway/Vercel para obtener la IP real del cliente.
// Sin esto, req.ip devuelve la IP del load balancer y el rate limiter
// trataría a todos los usuarios como si fueran el mismo origen.
app.set('trust proxy', 1);

// Middleware
app.use(cors());
app.use('/api/blog', blogRoutes);
app.use(express.json());
app.use(ocultarErroresInternos);

// Healthcheck de Railway: si el API no arranca o faltan migraciones, el deploy no reemplaza al anterior.
let estadoMigraciones: Promise<EstadoMigraciones> = verificarMigraciones();
app.get('/health', async (_req, res) => {
  let estado = await estadoMigraciones;
  if (!estado.ok) estado = await (estadoMigraciones = verificarMigraciones()); // reintenta (p. ej. BD caída al arrancar)
  if (!estado.ok) {
    console.error('[health] Migraciones no al día:', estado.error ?? estado.pendientes.join(', '));
    res.status(503).json({ ok: false, migraciones: estado });
    return;
  }
  res.json({ ok: true });
});

import authRoutes from './routes/auth.routes';

// Routes
app.use('/api/auth', authRoutes);
app.use('/api/clientes', clientesRoutes);
app.use('/api/vehiculos', vehiculosRoutes);
app.use('/api/ingresos', seguimientoInterno, ingresosRoutes);
app.use('/api/public/seguimiento', seguimientoPublico);
app.use('/api/marcas', marcasRoutes);
app.use('/api/upload', uploadRoutes);
app.use('/api/tecnicos', tecnicosRoutes);
app.use('/api/kiosco', kioscoRoutes);
app.use('/api/liquidaciones', liquidacionesRoutes);
app.use('/api/crm', crmRoutes);
app.use('/api/ai', aiRoutes);
app.use('/api/inventario', inventarioRoutes);
app.use('/api/cuentas', cuentasRoutes);
app.use('/api/movimientos', movimientosRoutes);
app.use('/api/recorridos', recorridosRoutes);
app.use('/api/gastos', gastosRoutes);
app.use('/api/public/precios', preciosRoutes);
app.use('/api/integraciones', integracionesRoutes);
app.get('/health', (req, res) => {
  res.json({ status: 'ok', message: 'Taller Mecánico API' });
});

app.listen(port, () => {
  console.log(`Server is running at http://localhost:${port}`);
});
// Forzar despliegue en Railway - fix is_verified founding admin 2026-05-16
