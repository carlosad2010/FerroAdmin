import { Router } from 'express';
import { resumenDashboard, reporteVentas } from '../controllers/dashboard.js';
import { requierePermiso, verificarToken } from '../middlewares/authMiddleware.js';

const router = Router();

router.use(verificarToken);
router.get('/resumen', requierePermiso('dashboard:ver'), resumenDashboard);
router.get('/ventas', requierePermiso('dashboard:ver'), reporteVentas); // T60

export default router;
