import { Router } from 'express';
import { listarActividad } from '../controllers/actividad.js';
import { requierePermiso, verificarToken } from '../middlewares/authMiddleware.js';

const router = Router();

router.use(verificarToken);
router.get('/', requierePermiso('dashboard:ver'), listarActividad);

export default router;
