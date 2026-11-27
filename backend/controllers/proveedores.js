import * as proveedoresService from '../services/proveedores.js';
import { validarPersona } from '../services/validacionPersona.js';
import { ErrorApi } from '../services/productos.js';

// Controladores de proveedores (T37, CONTRATO_API.md §5.10).
// Validan la entrada (§5.2), llaman al servicio y responden con el formato del §3.

const ENTERO_MAX = 2147483647;
const TIPOS_PERSONA = ['natural', 'empresa'];

const errorValidacion = (detalles) =>
  new ErrorApi(400, 'VALIDACION', 'Hay campos con errores', detalles);

const responderError = (error, res, next) => {
  if (!(error instanceof ErrorApi)) return next(error);
  const cuerpo = { codigo: error.codigo, mensaje: error.message };
  if (error.detalles) cuerpo.detalles = error.detalles;
  return res.status(error.status).json({ error: cuerpo });
};

const esObjeto = (valor) => valor !== null && typeof valor === 'object' && !Array.isArray(valor);

const enteroPositivo = (texto) => {
  if (typeof texto !== 'string' || !/^[1-9]\d*$/.test(texto)) return null;
  const numero = Number(texto);
  return numero <= ENTERO_MAX ? numero : null;
};

const leerId = (req) => {
  const id = enteroPositivo(req.params.id);
  if (id === null) throw errorValidacion([{ campo: 'id', mensaje: 'Debe ser un número entero positivo' }]);
  return id;
};

const leerBooleanoConsulta = (valor, campo, detalles) => {
  if (valor === undefined) return undefined;
  if (valor === 'true') return true;
  if (valor === 'false') return false;
  detalles.push({ campo, mensaje: 'Debe ser true o false' });
  return undefined;
};

// Cuerpo de POST y PUT. A diferencia de los clientes, el correo es obligatorio (§5.10).
const leerProveedor = (req) => {
  const { valores, detalles } = validarPersona(req.body, { correoObligatorio: true });
  if (detalles.length > 0) throw errorValidacion(detalles);
  return valores;
};

// Parámetros de GET /api/proveedores: buscar, activo, tipoPersona, pagina, limite.
const leerFiltros = (req) => {
  const { buscar, activo, tipoPersona, pagina, limite } = req.query;
  const detalles = [];
  const filtros = { pagina: 1, limite: 20 };

  if (buscar !== undefined) {
    if (typeof buscar !== 'string' || buscar.trim().length > 100) {
      detalles.push({ campo: 'buscar', mensaje: 'Debe ser un texto de máximo 100 caracteres' });
    } else if (buscar.trim() !== '') {
      filtros.buscar = buscar.trim();
    }
  }
  filtros.activo = leerBooleanoConsulta(activo, 'activo', detalles);
  if (tipoPersona !== undefined) {
    if (!TIPOS_PERSONA.includes(tipoPersona)) {
      detalles.push({ campo: 'tipoPersona', mensaje: 'Debe ser natural o empresa' });
    } else {
      filtros.tipoPersona = tipoPersona;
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

// GET /api/proveedores
export const listarProveedores = async (req, res, next) => {
  try {
    const { data, meta } = await proveedoresService.listarProveedores(leerFiltros(req));
    return res.status(200).json({ data, meta });
  } catch (error) {
    return responderError(error, res, next);
  }
};

// GET /api/proveedores/:id
export const obtenerProveedor = async (req, res, next) => {
  try {
    const proveedor = await proveedoresService.obtenerProveedor(leerId(req));
    return res.status(200).json({ data: proveedor });
  } catch (error) {
    return responderError(error, res, next);
  }
};

// POST /api/proveedores
export const crearProveedor = async (req, res, next) => {
  try {
    const proveedor = await proveedoresService.crearProveedor(leerProveedor(req));
    return res.status(201).json({ data: proveedor });
  } catch (error) {
    return responderError(error, res, next);
  }
};

// PUT /api/proveedores/:id
export const actualizarProveedor = async (req, res, next) => {
  try {
    const id = leerId(req);
    const proveedor = await proveedoresService.actualizarProveedor(id, leerProveedor(req));
    return res.status(200).json({ data: proveedor });
  } catch (error) {
    return responderError(error, res, next);
  }
};

// PATCH /api/proveedores/:id/estado
export const cambiarEstadoProveedor = async (req, res, next) => {
  try {
    const id = leerId(req);
    const activo = esObjeto(req.body) ? req.body.activo : undefined;
    if (typeof activo !== 'boolean') {
      throw errorValidacion([{ campo: 'activo', mensaje: 'Debe ser true o false' }]);
    }
    const proveedor = await proveedoresService.cambiarEstadoProveedor(id, activo);
    return res.status(200).json({ data: proveedor });
  } catch (error) {
    return responderError(error, res, next);
  }
};
