import { Router } from 'express';
import {
  listarClientes,
  obtenerCliente,
  crearCliente,
  actualizarCliente,
  cambiarEstadoCliente,
} from '../controllers/clientes.js';
import { requierePermiso, verificarToken } from '../middlewares/authMiddleware.js';

// Rutas de clientes (T38, CONTRATO_API.md §5.9). Se montan en /api/clientes.
const router = Router();

router.use(verificarToken);

router.get('/', requierePermiso('clientes:editar'), listarClientes);
router.get('/:id', requierePermiso('clientes:editar'), obtenerCliente);
router.post('/', requierePermiso('clientes:editar'), crearCliente);
router.put('/:id', requierePermiso('clientes:editar'), actualizarCliente);
router.patch('/:id/estado', requierePermiso('clientes:inactivar'), cambiarEstadoCliente);

export default router;