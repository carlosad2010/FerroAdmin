import { Router } from 'express';
import { obtenerTope, cambiarTope } from '../controllers/descuentos.js';
import { requierePermiso, verificarToken } from '../middlewares/authMiddleware.js';

// Parámetros del negocio (T41, CONTRATO_API.md §5.8). Se montan en /api/parametros.
// Por ahora solo existe el tope máximo de descuento.
const router = Router();

router.use(verificarToken);

router.get('/descuento-maximo', requierePermiso('ventas:crear', 'descuentos:gestionar'), obtenerTope);
router.put('/descuento-maximo', requierePermiso('descuentos:gestionar'), cambiarTope);

export default router;
