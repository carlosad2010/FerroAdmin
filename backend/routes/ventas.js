import { Router } from 'express';
import { registrarVenta, listarVentas, obtenerVenta, anularVenta } from '../controllers/ventas.js';
import { requierePermiso, verificarToken } from '../middlewares/authMiddleware.js';

// Rutas de ventas (T48 y T49, CONTRATO_API.md §5.11). Se montan en /api/ventas.
const router = Router();

router.use(verificarToken);

router.post('/', requierePermiso('ventas:crear'), registrarVenta);
router.get('/', requierePermiso('ventas:crear'), listarVentas);
router.get('/:id', requierePermiso('ventas:crear'), obtenerVenta);
router.post('/:id/anular', requierePermiso('ventas:anular'), anularVenta);

export default router;
