import { Router } from 'express';
import {
  listarDescuentos,
  obtenerDescuento,
  crearDescuento,
  actualizarDescuento,
  cambiarEstadoDescuento,
} from '../controllers/descuentos.js';
import { requierePermiso, verificarToken } from '../middlewares/authMiddleware.js';

// Rutas de descuentos (T41, CONTRATO_API.md §5.8). Se montan en /api/descuentos.
const router = Router();

router.use(verificarToken);

// El POS (ventas:crear) también lista, pero solo recibe los que puede usar.
router.get('/', requierePermiso('ventas:crear', 'descuentos:gestionar'), listarDescuentos);
router.get('/:id', requierePermiso('descuentos:gestionar'), obtenerDescuento);
router.post('/', requierePermiso('descuentos:gestionar'), crearDescuento);
router.put('/:id', requierePermiso('descuentos:gestionar'), actualizarDescuento);
router.patch('/:id/estado', requierePermiso('descuentos:gestionar'), cambiarEstadoDescuento);

export default router;
