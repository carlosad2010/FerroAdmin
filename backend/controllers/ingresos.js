import * as ingresosService from '../services/ingresos.js';
import { ErrorApi } from '../services/productos.js';

// Controladores de ingresos de mercancía (T65, CONTRATO_API.md §5.13).
// Validan la entrada, llaman al servicio y responden con el formato del §3.

const ENTERO_MAX = 2147483647;
const ESTADOS = ['registrado', 'anulado'];
const MAX_LINEAS = 100;
const MAX_CANTIDAD = 100000;
const MAX_REMISION = 60;
const MAX_OBSERVACIONES = 500;
const MOTIVO_MIN = 5;
const MOTIVO_MAX = 255;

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

// Entero que llega en el cuerpo JSON (ya es un número, no un texto).
const enteroDelCuerpo = (valor, minimo, maximo) =>
  Number.isInteger(valor) && valor >= minimo && valor <= maximo;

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

// Cuerpo de POST: { pedidoId, remision?, observaciones?, lineas: [{ productoId, cantidadRecibida }] }.
// Se informan todos los errores a la vez, cada uno con el campo exacto.
const leerIngreso = (req) => {
  const cuerpo = esObjeto(req.body) ? req.body : {};
  const detalles = [];
  const error = (campo, mensaje) => detalles.push({ campo, mensaje });

  if (!enteroDelCuerpo(cuerpo.pedidoId, 1, ENTERO_MAX)) error('pedidoId', 'Debe ser un número entero positivo');

  // Texto opcional: ausente o vacío => null; recortado; con un largo máximo.
  const textoOpcional = (campo, maximo) => {
    const valor = cuerpo[campo];
    if (valor === undefined || valor === null) return null;
    if (typeof valor !== 'string' || valor.trim().length > maximo) {
      error(campo, `Debe ser un texto de máximo ${maximo} caracteres`);
      return null;
    }
    return valor.trim() || null;
  };
  const remision = textoOpcional('remision', MAX_REMISION);
  const observaciones = textoOpcional('observaciones', MAX_OBSERVACIONES);

  const lineas = [];
  if (!Array.isArray(cuerpo.lineas) || cuerpo.lineas.length === 0) {
    error('lineas', 'Debe incluir al menos un producto');
  } else if (cuerpo.lineas.length > MAX_LINEAS) {
    error('lineas', `Un ingreso no puede tener más de ${MAX_LINEAS} productos`);
  } else {
    const vistos = new Set();
    cuerpo.lineas.forEach((linea, i) => {
      if (!esObjeto(linea)) return error(`lineas[${i}]`, 'Cada línea debe ser un objeto con productoId y cantidadRecibida');
      if (!enteroDelCuerpo(linea.productoId, 1, ENTERO_MAX)) {
        error(`lineas[${i}].productoId`, 'Debe ser un número entero positivo');
      } else if (vistos.has(linea.productoId)) {
        error(`lineas[${i}].productoId`, 'Este producto está repetido en el ingreso');
      } else {
        vistos.add(linea.productoId);
      }
      if (!enteroDelCuerpo(linea.cantidadRecibida, 0, MAX_CANTIDAD)) {
        error(`lineas[${i}].cantidadRecibida`, `Debe ser un número entero entre 0 y ${MAX_CANTIDAD}`);
      }
      lineas.push({ productoId: linea.productoId, cantidadRecibida: linea.cantidadRecibida });
    });
    // Las líneas con 0 dejan constancia de lo que no llegó, pero al menos una debe traer algo.
    if (detalles.length === 0 && !lineas.some((l) => l.cantidadRecibida > 0)) {
      error('lineas', 'Al menos un producto debe tener una cantidad recibida mayor que 0');
    }
  }

  if (detalles.length > 0) throw errorValidacion(detalles);
  return { pedidoId: cuerpo.pedidoId, remision, observaciones, lineas };
};

// Cuerpo de POST /:id/anular: { motivo } de 5 a 255 caracteres.
const leerMotivo = (req) => {
  const motivo = esObjeto(req.body) && typeof req.body.motivo === 'string' ? req.body.motivo.trim() : '';
  if (motivo.length < MOTIVO_MIN || motivo.length > MOTIVO_MAX) {
    throw errorValidacion([{ campo: 'motivo', mensaje: `Debe tener entre ${MOTIVO_MIN} y ${MOTIVO_MAX} caracteres` }]);
  }
  return motivo;
};

// Parámetros de GET /api/ingresos: pedidoId, proveedorId, estado, desde, hasta, pagina, limite.
const leerFiltros = (req) => {
  const { pedidoId, proveedorId, estado, desde, hasta, pagina, limite } = req.query;
  const detalles = [];
  const filtros = { pagina: 1, limite: 20 };

  for (const [campo, valor] of [['pedidoId', pedidoId], ['proveedorId', proveedorId]]) {
    if (valor === undefined) continue;
    filtros[campo] = enteroPositivo(valor);
    if (filtros[campo] === null) detalles.push({ campo, mensaje: 'Debe ser un número entero positivo' });
  }
  if (estado !== undefined) {
    if (!ESTADOS.includes(estado)) {
      detalles.push({ campo: 'estado', mensaje: `Debe ser uno de: ${ESTADOS.join(', ')}` });
    } else {
      filtros.estado = estado;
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

// GET /api/ingresos
export const listarIngresos = async (req, res, next) => {
  try {
    const { data, meta } = await ingresosService.listarIngresos(leerFiltros(req));
    return res.status(200).json({ data, meta });
  } catch (error) {
    return responderError(error, res, next);
  }
};

// GET /api/ingresos/:id
export const obtenerIngreso = async (req, res, next) => {
  try {
    const ingreso = await ingresosService.obtenerIngreso(leerId(req));
    return res.status(200).json({ data: ingreso });
  } catch (error) {
    return responderError(error, res, next);
  }
};

// POST /api/ingresos
export const registrarIngreso = async (req, res, next) => {
  try {
    const ingreso = await ingresosService.registrarIngreso(leerIngreso(req), { usuarioId: req.usuario.id });
    return res.status(201).json({ data: ingreso });
  } catch (error) {
    return responderError(error, res, next);
  }
};

// POST /api/ingresos/:id/anular
export const anularIngreso = async (req, res, next) => {
  try {
    const id = leerId(req);
    const ingreso = await ingresosService.anularIngreso(id, { motivo: leerMotivo(req) }, { usuarioId: req.usuario.id });
    return res.status(200).json({ data: ingreso });
  } catch (error) {
    return responderError(error, res, next);
  }
};
