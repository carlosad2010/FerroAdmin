import * as ventasService from '../services/ventas.js';
import { ErrorApi } from '../services/productos.js';

// Controladores de ventas (T48, CONTRATO_API.md §5.11).
// Validan la entrada (§5.2), revisan los permisos finos y responden con el formato del §3.

const ENTERO_MAX = 2147483647;
const MEDIOS_PAGO = ['efectivo', 'tarjeta', 'transferencia'];
const ESTADOS = ['registrada', 'anulada'];
const MAX_LINEAS = 100;
// Límite seguro para montos en pesos (BIGINT cabe de sobra; JavaScript es exacto hasta 2^53).
const PESOS_MAX = Number.MAX_SAFE_INTEGER;

const errorValidacion = (detalles) => new ErrorApi(400, 'VALIDACION', 'Hay campos con errores', detalles);

const responderError = (error, res, next) => {
  if (!(error instanceof ErrorApi)) return next(error);
  const cuerpo = { codigo: error.codigo, mensaje: error.message };
  if (error.detalles) cuerpo.detalles = error.detalles;
  return res.status(error.status).json({ error: cuerpo });
};

const esObjeto = (valor) => valor !== null && typeof valor === 'object' && !Array.isArray(valor);
const esEnteroPositivo = (valor) => Number.isInteger(valor) && valor >= 1 && valor <= ENTERO_MAX;
const enteroPositivo = (texto) => {
  if (typeof texto !== 'string' || !/^[1-9]\d*$/.test(texto)) return null;
  const numero = Number(texto);
  return numero <= ENTERO_MAX ? numero : null;
};
const tieneDosDecimales = (numero) => Math.abs(numero * 100 - Math.round(numero * 100)) < 1e-9;
const esPorcentaje = (valor) =>
  typeof valor === 'number' && Number.isFinite(valor) && valor > 0 && valor <= 100 && tieneDosDecimales(valor);
const esFecha = (texto) => {
  if (typeof texto !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(texto)) return false;
  const fecha = new Date(`${texto}T00:00:00Z`);
  return !Number.isNaN(fecha.getTime()) && fecha.toISOString().slice(0, 10) === texto;
};

const tienePermiso = (req, permiso) =>
  Array.isArray(req.usuario?.permisos) && req.usuario.permisos.includes(permiso);

const sinPermisoDescuentoLibre = () =>
  new ErrorApi(403, 'SIN_PERMISO', 'No tienes permiso para escribir un descuento libre');

// ---------- Validación de la venta ----------

const leerVenta = (req) => {
  const cuerpo = esObjeto(req.body) ? req.body : {};
  const detalles = [];
  const { items, descuentoVentaId, descuentoVentaLibrePct, clienteId, medioPago, recibido, referencia } = cuerpo;

  if (!Array.isArray(items) || items.length === 0) {
    detalles.push({ campo: 'items', mensaje: 'La venta debe tener al menos un producto' });
  } else if (items.length > MAX_LINEAS) {
    detalles.push({ campo: 'items', mensaje: `La venta puede tener máximo ${MAX_LINEAS} productos` });
  }

  const lineas = [];
  const vistos = new Set();
  (Array.isArray(items) ? items.slice(0, MAX_LINEAS) : []).forEach((item, i) => {
    const linea = esObjeto(item) ? item : {};
    if (!esEnteroPositivo(linea.productoId)) {
      detalles.push({ campo: `items[${i}].productoId`, mensaje: 'Debe ser un número entero positivo' });
    } else if (vistos.has(linea.productoId)) {
      detalles.push({ campo: `items[${i}].productoId`, mensaje: 'Cada producto va en una sola línea: suma la cantidad' });
    } else {
      vistos.add(linea.productoId);
    }
    if (!esEnteroPositivo(linea.cantidad)) {
      detalles.push({ campo: `items[${i}].cantidad`, mensaje: 'Debe ser un número entero mayor o igual a 1' });
    }
    if (linea.descuentoId !== undefined && linea.descuentoId !== null && !esEnteroPositivo(linea.descuentoId)) {
      detalles.push({ campo: `items[${i}].descuentoId`, mensaje: 'Debe ser un número entero positivo' });
    }
    if (linea.descuentoLibrePct !== undefined && linea.descuentoLibrePct !== null && !esPorcentaje(linea.descuentoLibrePct)) {
      detalles.push({ campo: `items[${i}].descuentoLibrePct`, mensaje: 'Debe ser un número mayor que 0, con máximo 2 decimales' });
    }
    const tieneId = linea.descuentoId !== undefined && linea.descuentoId !== null;
    const tieneLibre = linea.descuentoLibrePct !== undefined && linea.descuentoLibrePct !== null;
    if (tieneId && tieneLibre) {
      detalles.push({ campo: `items[${i}].descuentoLibrePct`, mensaje: 'Elige un descuento creado o uno libre, no ambos' });
    }
    lineas.push({
      productoId: linea.productoId,
      cantidad: linea.cantidad,
      descuentoId: tieneId ? linea.descuentoId : undefined,
      descuentoLibrePct: tieneLibre ? linea.descuentoLibrePct : undefined,
    });
  });

  const ventaConId = descuentoVentaId !== undefined && descuentoVentaId !== null;
  const ventaConLibre = descuentoVentaLibrePct !== undefined && descuentoVentaLibrePct !== null;
  if (ventaConId && !esEnteroPositivo(descuentoVentaId)) {
    detalles.push({ campo: 'descuentoVentaId', mensaje: 'Debe ser un número entero positivo' });
  }
  if (ventaConLibre && !esPorcentaje(descuentoVentaLibrePct)) {
    detalles.push({ campo: 'descuentoVentaLibrePct', mensaje: 'Debe ser un número mayor que 0, con máximo 2 decimales' });
  }
  if (ventaConId && ventaConLibre) {
    detalles.push({ campo: 'descuentoVentaLibrePct', mensaje: 'Elige un descuento creado o uno libre, no ambos' });
  }

  if (clienteId !== undefined && clienteId !== null && !esEnteroPositivo(clienteId)) {
    detalles.push({ campo: 'clienteId', mensaje: 'Debe ser un número entero positivo' });
  }

  if (!MEDIOS_PAGO.includes(medioPago)) {
    detalles.push({ campo: 'medioPago', mensaje: 'Debe ser efectivo, tarjeta o transferencia' });
  }
  // recibido: obligatorio en efectivo; se ignora en los otros medios (§5.2).
  if (medioPago === 'efectivo' && (!Number.isInteger(recibido) || recibido < 0 || recibido > PESOS_MAX)) {
    detalles.push({ campo: 'recibido', mensaje: 'En efectivo, lo recibido es obligatorio y en pesos enteros' });
  }
  // referencia: opcional con tarjeta o transferencia; se ignora en efectivo.
  let referenciaLimpia = null;
  if (medioPago !== 'efectivo' && referencia !== undefined && referencia !== null) {
    if (typeof referencia !== 'string' || referencia.trim().length > 60) {
      detalles.push({ campo: 'referencia', mensaje: 'Debe ser un texto de máximo 60 caracteres' });
    } else {
      referenciaLimpia = referencia.trim() || null;
    }
  }

  if (detalles.length > 0) throw errorValidacion(detalles);
  return {
    items: lineas,
    descuentoVentaId: ventaConId ? descuentoVentaId : undefined,
    descuentoVentaLibrePct: ventaConLibre ? descuentoVentaLibrePct : undefined,
    clienteId: clienteId ?? null,
    medioPago,
    recibido: medioPago === 'efectivo' ? recibido : null,
    referencia: referenciaLimpia,
  };
};

const leerFiltros = (req) => {
  const { desde, hasta, estado, clienteId, buscar, vendedorId, pagina, limite } = req.query;
  const detalles = [];
  const filtros = { pagina: 1, limite: 20 };

  for (const [campo, valor] of [['desde', desde], ['hasta', hasta]]) {
    if (valor === undefined) continue;
    if (!esFecha(valor)) detalles.push({ campo, mensaje: 'Debe ser una fecha AAAA-MM-DD' });
    else filtros[campo] = valor;
  }
  if (filtros.desde && filtros.hasta && filtros.desde > filtros.hasta) {
    detalles.push({ campo: 'hasta', mensaje: 'No puede ser anterior a desde' });
  }
  if (estado !== undefined) {
    if (!ESTADOS.includes(estado)) detalles.push({ campo: 'estado', mensaje: 'Debe ser registrada o anulada' });
    else filtros.estado = estado;
  }
  if (buscar !== undefined) {
    if (typeof buscar !== 'string' || buscar.trim().length > 20) {
      detalles.push({ campo: 'buscar', mensaje: 'Debe ser un texto de máximo 20 caracteres' });
    } else if (buscar.trim() !== '') {
      filtros.buscar = buscar.trim();
    }
  }
  for (const [campo, valor] of [['clienteId', clienteId], ['vendedorId', vendedorId], ['pagina', pagina]]) {
    if (valor === undefined) continue;
    filtros[campo] = enteroPositivo(valor);
    if (filtros[campo] === null) detalles.push({ campo, mensaje: 'Debe ser un número entero positivo' });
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

// POST /api/ventas
export const registrarVenta = async (req, res, next) => {
  try {
    const datos = leerVenta(req);

    // Descuento libre: solo con ventas:descuento_libre (administrador). Un empleado recibe 403 (§6.1, regla 5).
    const usaLibre =
      datos.descuentoVentaLibrePct !== undefined ||
      datos.items.some((item) => item.descuentoLibrePct !== undefined);
    if (usaLibre && !tienePermiso(req, 'ventas:descuento_libre')) throw sinPermisoDescuentoLibre();

    const venta = await ventasService.registrarVenta(datos, { usuarioId: req.usuario.id });
    return res.status(201).json({ data: venta });
  } catch (error) {
    return responderError(error, res, next);
  }
};

// GET /api/ventas
export const listarVentas = async (req, res, next) => {
  try {
    const filtros = leerFiltros(req);
    // Sin ventas:ver_todas (el empleado) solo ve sus ventas: se ignora vendedorId.
    if (!tienePermiso(req, 'ventas:ver_todas')) filtros.vendedorId = req.usuario.id;
    const { data, meta } = await ventasService.listarVentas(filtros);
    return res.status(200).json({ data, meta });
  } catch (error) {
    return responderError(error, res, next);
  }
};

// GET /api/ventas/:id
export const obtenerVenta = async (req, res, next) => {
  try {
    const id = enteroPositivo(req.params.id);
    if (id === null) throw errorValidacion([{ campo: 'id', mensaje: 'Debe ser un número entero positivo' }]);
    // La venta de otro vendedor, para un empleado, "no existe" (404).
    const soloDelVendedor = tienePermiso(req, 'ventas:ver_todas') ? null : req.usuario.id;
    const venta = await ventasService.obtenerVenta(id, { soloDelVendedor });
    return res.status(200).json({ data: venta });
  } catch (error) {
    return responderError(error, res, next);
  }
};

// POST /api/ventas/:id/anular
export const anularVenta = async (req, res, next) => {
  try {
    const id = enteroPositivo(req.params.id);
    if (id === null) throw errorValidacion([{ campo: 'id', mensaje: 'Debe ser un número entero positivo' }]);
    // El motivo es obligatorio: de 5 a 255 caracteres.
    const motivo = esObjeto(req.body) && typeof req.body.motivo === 'string' ? req.body.motivo.trim() : '';
    if (motivo.length < 5 || motivo.length > 255) {
      throw errorValidacion([{ campo: 'motivo', mensaje: 'Debe tener entre 5 y 255 caracteres' }]);
    }
    const venta = await ventasService.anularVenta(id, { motivo }, { usuarioId: req.usuario.id });
    return res.status(200).json({ data: venta });
  } catch (error) {
    return responderError(error, res, next);
  }
};