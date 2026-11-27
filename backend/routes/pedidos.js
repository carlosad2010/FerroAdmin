import { Router } from 'express';
import {
  listarPedidos,
  obtenerPedido,
  crearPedido,
  actualizarPedido,
  enviarPedido,
  cancelarPedido,
  cerrarPedido,
} from '../controllers/pedidos.js';
import { requierePermiso, verificarToken } from '../middlewares/authMiddleware.js';

// Rutas de pedidos (T50, CONTRATO_API.md §5.12). Se montan en /api/pedidos.
const router = Router();

router.use(verificarToken);

router.get('/', requierePermiso('pedidos:editar'), listarPedidos);
router.get('/:id', requierePermiso('pedidos:editar'), obtenerPedido);
router.post('/', requierePermiso('pedidos:editar'), crearPedido);
router.put('/:id', requierePermiso('pedidos:editar'), actualizarPedido);
router.post('/:id/enviar', requierePermiso('pedidos:enviar'), enviarPedido);
router.post('/:id/cancelar', requierePermiso('pedidos:cancelar'), cancelarPedido);
router.post('/:id/cerrar', requierePermiso('pedidos:cancelar'), cerrarPedido);

export default router;