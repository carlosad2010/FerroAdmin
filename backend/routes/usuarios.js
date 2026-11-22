import { Router } from 'express';
import {
  cambiarEstado,
  cambiarRol,
  listarUsuarios,
  resolverSolicitud,
} from '../controllers/usuarios.js';
import { requierePermiso, verificarToken } from '../middlewares/authMiddleware.js';

const router = Router();

router.use(verificarToken, requierePermiso('usuarios:gestionar'));
router.get('/', listarUsuarios);
router.patch('/:id/rol', cambiarRol);
router.patch('/:id/estado', cambiarEstado);
router.patch('/:id/solicitud', resolverSolicitud);

export default router;
