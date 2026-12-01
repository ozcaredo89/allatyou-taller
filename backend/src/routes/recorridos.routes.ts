import { Router } from 'express';
import { cajaEndpoint } from '../controllers/cuentas.controller';
import { seguimientoDb } from '../config/seguimientoDb';
import { requireAuth } from '../middlewares/auth.middleware';

const router = Router();
router.use(requireAuth);

const estado = cajaEndpoint(async (req, res) => {
  const { recorrido } = req.params;
  if (typeof recorrido !== 'string' || !/^[a-z0-9-]{1,64}$/.test(recorrido) || !req.user?.id) {
    res.sendStatus(400);
    return;
  }
  res.set('Cache-Control', 'no-store');
  const params = [req.empresa_id, req.user.id, recorrido];
  if (req.method === 'PUT') {
    await seguimientoDb().query(`INSERT INTO taller_recorridos_vistos (empresa_id,usuario_id,recorrido)
      VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`, params);
    res.sendStatus(204);
    return;
  }
  const { rowCount } = await seguimientoDb().query(`SELECT 1 FROM taller_recorridos_vistos
    WHERE empresa_id=$1 AND usuario_id=$2 AND recorrido=$3`, params);
  res.json({ visto: Boolean(rowCount) });
});

router.get('/:recorrido', estado);
router.put('/:recorrido', estado);
export default router;
