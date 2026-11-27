import * as pedidosService from '../services/pedidos.js';
import { ErrorApi } from '../services/productos.js';

// Controladores de pedidos (T50, CONTRATO_API.md §5.12).
// Validan la entrada, llaman al servicio y responden con el formato del §3.

const ENTERO_MAX = 2147483647;
const ESTADOS = ['borrador', 'enviado', 'recibido_parcial', 'recibido', 'cancelado'];
const MAX_LINEAS = 100;
const MAX_CANTIDAD = 100000;
const MAX_NOTAS = 500;

const errorValidacion = (detalles) =>
  new ErrorApi(400, 'VALIDACION', 'Hay campos con errores', detalles);

const responderError = (error, res, next) => {
  if (!(error instanceof ErrorApi)) return next(error);
  const cuerpo = { codigo: error.codigo, mensaje: error.message };
  if (error.detalles) cuerpo.detalles = error.detalles;
  return res.status(error.status).json({ error: cuerpo });
};

const esObjeto = (valor) => valor !== null && typeof valor === 'object' && !Array.isArray(valor);

// Entero positivo escrito como texto (parámetros de la dirección).
const enteroPositivo = (texto) => {
  if (typeof texto !== 'string' || !/^[1-9]\d*$/.test(texto)) return null;
  const numero = Number(texto);
  return numero <= ENTERO_MAX ? numero : null;
};

// Entero positivo que llega en el cuerpo JSON (ya es un número, no un texto).
const enteroDelCuerpo = (valor, maximo = ENTERO_MAX) =>
  Number.isInteger(valor) && valor >= 1 && valor <= maximo;

// Fecha AAAA-MM-DD que existe de verdad (no acepta 2026-02-31).
const fechaValida = (texto) => {
  if (typeof texto !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(texto)) return false;
  const fecha = new Date(`${texto}T00:00:00Z`);
  return !Number.isNaN(fecha.getTime()) && fecha.toISOString().slice(0, 10) === texto;
};

const leerId = (req) => {
  const id = enteroPositivo(req.params.id);
  if (id === null) throw errorValidacion([{ campo: 'id', mensaje: 'Debe ser un número entero positivo' }]);
  return id;
};

// Cuerpo de POST y PUT: { proveedorId, notas, items: [{ productoId, cantidad }] }.
// Se informan todos los errores a la vez, cada uno con el campo exacto.
const leerPedido = (req) => {
  const cuerpo = esObjeto(req.body) ? req.body : {};
  const detalles = [];
  const error = (campo, mensaje) => detalles.push({ campo, mensaje });

  if (!enteroDelCuerpo(cuerpo.proveedorId)) error('proveedorId', 'Debe ser un número entero positivo');

  let notas = null;
  if (cuerpo.notas !== undefined && cuerpo.notas !== null) {
    if (typeof cuerpo.notas !== 'string' || cuerpo.notas.trim().length > MAX_NOTAS) {
      error('notas', `Debe ser un texto de máximo ${MAX_NOTAS} caracteres`);
    } else {
      notas = cuerpo.notas.trim() || null;
    }
  }

  const items = [];
  if (!Array.isArray(cuerpo.items) || cuerpo.items.length === 0) {
    error('items', 'Debe incluir al menos un producto');
  } else if (cuerpo.items.length > MAX_LINEAS) {
    error('items', `Un pedido no puede tener más de ${MAX_LINEAS} productos`);
  } else {
    const vistos = new Set();
    cuerpo.items.forEach((item, i) => {
      if (!esObjeto(item)) return error(`items[${i}]`, 'Cada producto debe ser un objeto con productoId y cantidad');
      if (!enteroDelCuerpo(item.productoId)) {
        error(`items[${i}].productoId`, 'Debe ser un número entero positivo');
      } else if (vistos.has(item.productoId)) {
        error(`items[${i}].productoId`, 'Este producto está repetido en el pedido');
      } else {
        vistos.add(item.productoId);
      }
      if (!enteroDelCuerpo(item.cantidad, MAX_CANTIDAD)) {
        error(`items[${i}].cantidad`, `Debe ser un número entero entre 1 y ${MAX_CANTIDAD}`);
      }
      items.push({ productoId: item.productoId, cantidad: item.cantidad });
    });
  }

  if (detalles.length > 0) throw errorValidacion(detalles);
  return { proveedorId: cuerpo.proveedorId, notas, items };
};

// Parámetros de GET /api/pedidos: estado, proveedorId, desde, hasta, buscar, pagina, limite.
const leerFiltros = (req) => {
  const { estado, proveedorId, desde, hasta, buscar, pagina, limite } = req.query;
  const detalles = [];
  const filtros = { pagina: 1, limite: 20 };

  if (estado !== undefined) {
    if (!ESTADOS.includes(estado)) {
      detalles.push({ campo: 'estado', mensaje: `Debe ser uno de: ${ESTADOS.join(', ')}` });
    } else {
      filtros.estado = estado;
    }
  }
  if (proveedorId !== undefined) {
    filtros.proveedorId = enteroPositivo(proveedorId);
    if (filtros.proveedorId === null) {
      detalles.push({ campo: 'proveedorId', mensaje: 'Debe ser un número entero positivo' });
    }
  }
  for (const [campo, valor] of [['desde', desde], ['hasta', hasta]]) {
    if (valor === undefined) continue;
    if (fechaValida(valor)) filtros[campo] = valor;
    else detalles.push({ campo, mensaje: 'Debe ser una fecha con el formato AAAA-MM-DD' });
  }
  if (filtros.desde && filtros.hasta && filtros.desde > filtros.hasta) {
    detalles.push({ campo: 'desde', mensaje: 'No puede ser posterior a hasta' });
  }
  if (buscar !== undefined) {
    if (typeof buscar !== 'string' || buscar.trim().length > 50) {
      detalles.push({ campo: 'buscar', mensaje: 'Debe ser un texto de máximo 50 caracteres' });
    } else if (buscar.trim() !== '') {
      filtros.buscar = buscar.trim();
    }
  }
  if (pagina !== undefined) {
    filtros.pagina = enteroPositivo(pagina);
    if (filtros.pagina === null) {
      detalles.push({ campo: 'pagina', mensaje: 'Debe ser un número entero mayor o igual a 1' });
    }
  }
  if (limite !== undefined) {
    filtros.limite = enteroPositivo(limite);
    if (filtros.limite === null || filtros.limite > 100) {
      detalles.push({ campo: 'limite', mensaje: 'Debe ser un número entero entre 1 y 100' });
    }
  }

  if (detalles.length > 0) throw errorValidacion(detalles);
  return filtros;
};

// ---------- Controladores ----------

// GET /api/pedidos
export const listarPedidos = async (req, res, next) => {
  try {
    const { data, meta } = await pedidosService.listarPedidos(leerFiltros(req));
    return res.status(200).json({ data, meta });
  } catch (error) {
    return responderError(error, res, next);
  }
};

// GET /api/pedidos/:id
export const obtenerPedido = async (req, res, next) => {
  try {
    const pedido = await pedidosService.obtenerPedido(leerId(req));
    return res.status(200).json({ data: pedido });
  } catch (error) {
    return responderError(error, res, next);
  }
};

// POST /api/pedidos
export const crearPedido = async (req, res, next) => {
  try {
    const pedido = await pedidosService.crearPedido(leerPedido(req), { usuarioId: req.usuario.id });
    return res.status(201).json({ data: pedido });
  } catch (error) {
    return responderError(error, res, next);
  }
};

// PUT /api/pedidos/:id
export const actualizarPedido = async (req, res, next) => {
  try {
    const id = leerId(req);
    const pedido = await pedidosService.actualizarPedido(id, leerPedido(req));
    return res.status(200).json({ data: pedido });
  } catch (error) {
    return responderError(error, res, next);
  }
};

// POST /api/pedidos/:id/enviar
export const enviarPedido = async (req, res, next) => {
  try {
    const pedido = await pedidosService.enviarPedido(leerId(req), { usuarioId: req.usuario.id });
    return res.status(200).json({ data: pedido });
  } catch (error) {
    return responderError(error, res, next);
  }
};

// POST /api/pedidos/:id/cancelar
export const cancelarPedido = async (req, res, next) => {
  try {
    const pedido = await pedidosService.cancelarPedido(leerId(req), { usuarioId: req.usuario.id });
    return res.status(200).json({ data: pedido });
  } catch (error) {
    return responderError(error, res, next);
  }
};

// POST /api/pedidos/:id/cerrar
export const cerrarPedido = async (req, res, next) => {
  try {
    const pedido = await pedidosService.cerrarPedido(leerId(req), { usuarioId: req.usuario.id });
    return res.status(200).json({ data: pedido });
  } catch (error) {
    return responderError(error, res, next);
  }
};