import * as usuariosService from '../services/usuarios.js';
import { ErrorApi } from '../services/usuarios.js';

const ENTERO_MAX = 2147483647;
const LIMITE_MAX = 100;
const ROLES = ['administrador', 'empleado'];
const ACCIONES_SOLICITUD = ['aprobar', 'rechazar'];

const errorValidacion = (detalles) =>
  new ErrorApi(400, 'VALIDACION', 'Hay campos con errores', detalles);

const responderError = (error, res, next) => {
  if (!(error instanceof ErrorApi)) return next(error);

  const cuerpo = { codigo: error.codigo, mensaje: error.message };
  if (error.detalles) cuerpo.detalles = error.detalles;
  return res.status(error.status).json({ error: cuerpo });
};

const esObjeto = (valor) =>
  valor !== null && typeof valor === 'object' && !Array.isArray(valor);

const enteroPositivo = (texto) => {
  if (typeof texto !== 'string' || !/^[1-9]\d*$/.test(texto)) return null;
  const numero = Number(texto);
  return numero <= ENTERO_MAX ? numero : null;
};

const leerId = (req) => {
  const id = enteroPositivo(req.params.id);
  if (id === null) {
    throw errorValidacion([
      { campo: 'id', mensaje: 'Debe ser un número entero positivo' },
    ]);
  }
  return id;
};

const leerFiltros = (req) => {
  const { buscar, rol, activo, solicitud, pagina, limite } = req.query;
  const filtros = { pagina: 1, limite: 20 };
  const detalles = [];

  if (buscar !== undefined) {
    if (typeof buscar !== 'string' || buscar.trim().length > 150) {
      detalles.push({ campo: 'buscar', mensaje: 'Debe ser un texto de máximo 150 caracteres' });
    } else if (buscar.trim() !== '') {
      filtros.buscar = buscar.trim();
    }
  }

  if (rol !== undefined) {
    if (!ROLES.includes(rol)) {
      detalles.push({ campo: 'rol', mensaje: `Debe ser uno de: ${ROLES.join(', ')}` });
    } else {
      filtros.rol = rol;
    }
  }

  if (activo !== undefined) {
    if (activo !== 'true' && activo !== 'false') {
      detalles.push({ campo: 'activo', mensaje: 'Debe ser true o false' });
    } else {
      filtros.activo = activo === 'true';
    }
  }

  if (solicitud !== undefined) {
    if (solicitud !== 'pendiente') {
      detalles.push({ campo: 'solicitud', mensaje: 'El único valor permitido es pendiente' });
    } else {
      filtros.solicitud = solicitud;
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
    if (filtros.limite === null || filtros.limite > LIMITE_MAX) {
      detalles.push({ campo: 'limite', mensaje: 'Debe ser un número entero entre 1 y 100' });
    }
  }

  if (detalles.length > 0) throw errorValidacion(detalles);
  return filtros;
};

const leerRol = (req) => {
  const cuerpo = esObjeto(req.body) ? req.body : {};
  if (cuerpo.rol === undefined || cuerpo.rol === null) {
    throw errorValidacion([{ campo: 'rol', mensaje: 'El rol es obligatorio' }]);
  }
  if (typeof cuerpo.rol !== 'string' || !ROLES.includes(cuerpo.rol)) {
    throw errorValidacion([
      { campo: 'rol', mensaje: `Debe ser uno de: ${ROLES.join(', ')}` },
    ]);
  }
  return cuerpo.rol;
};

const leerEstado = (req) => {
  const cuerpo = esObjeto(req.body) ? req.body : {};
  if (typeof cuerpo.activo !== 'boolean') {
    throw errorValidacion([{ campo: 'activo', mensaje: 'Debe ser true o false' }]);
  }
  return cuerpo.activo;
};

const leerAccionSolicitud = (req) => {
  const cuerpo = esObjeto(req.body) ? req.body : {};
  if (typeof cuerpo.accion !== 'string' || !ACCIONES_SOLICITUD.includes(cuerpo.accion)) {
    throw errorValidacion([
      { campo: 'accion', mensaje: `Debe ser una de: ${ACCIONES_SOLICITUD.join(', ')}` },
    ]);
  }
  return cuerpo.accion;
};

export const listarUsuarios = async (req, res, next) => {
  try {
    const resultado = await usuariosService.listarUsuarios(leerFiltros(req));
    return res.status(200).json(resultado);
  } catch (error) {
    return responderError(error, res, next);
  }
};

export const cambiarRol = async (req, res, next) => {
  try {
    const data = await usuariosService.cambiarRolUsuario({
      id: leerId(req),
      rol: leerRol(req),
      actorId: req.usuario.id,
    });
    return res.status(200).json({ data });
  } catch (error) {
    return responderError(error, res, next);
  }
};

export const cambiarEstado = async (req, res, next) => {
  try {
    const data = await usuariosService.cambiarEstadoUsuario({
      id: leerId(req),
      activo: leerEstado(req),
      actorId: req.usuario.id,
    });
    return res.status(200).json({ data });
  } catch (error) {
    return responderError(error, res, next);
  }
};

export const resolverSolicitud = async (req, res, next) => {
  try {
    const data = await usuariosService.resolverSolicitudAdmin({
      id: leerId(req),
      accion: leerAccionSolicitud(req),
      actorId: req.usuario.id,
    });
    return res.status(200).json({ data });
  } catch (error) {
    return responderError(error, res, next);
  }
};
