import { Router } from 'express';
import {
  listarProveedores,
  obtenerProveedor,
  crearProveedor,
  actualizarProveedor,
  cambiarEstadoProveedor,
} from '../controllers/proveedores.js';
import { requierePermiso, verificarToken } from '../middlewares/authMiddleware.js';

// Rutas de proveedores (T37, CONTRATO_API.md §5.10). Se montan en /api/proveedores.
const router = Router();

router.use(verificarToken);

router.get('/', requierePermiso('proveedores:ver'), listarProveedores);
router.get('/:id', requierePermiso('proveedores:ver'), obtenerProveedor);
router.post('/', requierePermiso('proveedores:editar'), crearProveedor);
router.put('/:id', requierePermiso('proveedores:editar'), actualizarProveedor);
router.patch('/:id/estado', requierePermiso('proveedores:editar'), cambiarEstadoProveedor);

export default router;