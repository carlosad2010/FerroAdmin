import { Router } from 'express';
import {
  listarIngresos,
  obtenerIngreso,
  registrarIngreso,
  anularIngreso,
} from '../controllers/ingresos.js';
import { requierePermiso, verificarToken } from '../middlewares/authMiddleware.js';

// Rutas de ingresos de mercancía (T65, CONTRATO_API.md §5.13). Se montan en /api/ingresos.
const router = Router();

router.use(verificarToken);

router.get('/', requierePermiso('ingresos:ver'), listarIngresos);
router.get('/:id', requierePermiso('ingresos:ver'), obtenerIngreso);
router.post('/', requierePermiso('ingresos:crear'), registrarIngreso);
router.post('/:id/anular', requierePermiso('ingresos:anular'), anularIngreso);

export default router;