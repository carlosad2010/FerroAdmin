import { Router } from 'express';
import { registrarVenta, listarVentas, obtenerVenta } from '../controllers/ventas.js';
import { requierePermiso, verificarToken } from '../middlewares/authMiddleware.js';

// Rutas de ventas (T48, CONTRATO_API.md §5.11). Se montan en /api/ventas.
// La anulación (POST /:id/anular) es la T49.
const router = Router();

router.use(verificarToken);

router.post('/', requierePermiso('ventas:crear'), registrarVenta);
router.get('/', requierePermiso('ventas:crear'), listarVentas);
router.get('/:id', requierePermiso('ventas:crear'), obtenerVenta);

export default router;
