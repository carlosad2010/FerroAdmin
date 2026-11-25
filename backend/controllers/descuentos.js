import * as descuentosService from '../services/descuentos.js';
import { ErrorApi } from '../services/productos.js';

// Controladores de descuentos y del tope máximo (T41, CONTRATO_API.md §5.8).
// Validan la entrada (§5.2), llaman al servicio y responden con el formato del §3.

const ENTERO_MAX = 2147483647;
const ALCANCES = ['venta', 'categoria', 'producto'];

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

const esEnteroPositivo = (valor) => Number.isInteger(valor) && valor >= 1 && valor <= ENTERO_MAX;

const tieneDosDecimales = (numero) => Math.abs(numero * 100 - Math.round(numero * 100)) < 1e-9;

// Fecha AAAA-MM-DD que exista de verdad (no 2026-02-30).
const esFecha = (texto) => {
  if (typeof texto !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(texto)) return false;
  const fecha = new Date(`${texto}T00:00:00Z`);
  return !Number.isNaN(fecha.getTime()) && fecha.toISOString().slice(0, 10) === texto;
};

const leerId = (req) => {
  const id = enteroPositivo(req.params.id);
  if (id === null) throw errorValidacion([{ campo: 'id', mensaje: 'Debe ser un número entero positivo' }]);
  return id;
};

const tienePermiso = (req, permiso) =>
  Array.isArray(req.usuario?.permisos) && req.usuario.permisos.includes(permiso);

// ---------- Validaciones ----------

/** Valida los campos de POST y PUT (§5.2). El tope se revisa en el servicio. */
const leerDescuento = (req) => {
  const cuerpo = esObjeto(req.body) ? req.body : {};
  const detalles = [];

  const nombre = typeof cuerpo.nombre === 'string' ? cuerpo.nombre.trim() : '';
  if (cuerpo.nombre === undefined || cuerpo.nombre === null) {
    detalles.push({ campo: 'nombre', mensaje: 'El nombre es obligatorio' });
  } else if (typeof cuerpo.nombre !== 'string' || nombre.length < 2 || nombre.length > 100) {
    detalles.push({ campo: 'nombre', mensaje: 'Debe tener entre 2 y 100 caracteres' });
  }

  const { porcentaje, alcance } = cuerpo;
  if (porcentaje === undefined || porcentaje === null) {
    detalles.push({ campo: 'porcentaje', mensaje: 'El porcentaje es obligatorio' });
  } else if (typeof porcentaje !== 'number' || !Number.isFinite(porcentaje) || porcentaje <= 0 || porcentaje > 100) {
    detalles.push({ campo: 'porcentaje', mensaje: 'Debe ser un número mayor que 0 y hasta 100' });
  } else if (!tieneDosDecimales(porcentaje)) {
    detalles.push({ campo: 'porcentaje', mensaje: 'Debe tener máximo 2 decimales' });
  }

  if (!ALCANCES.includes(alcance)) {
    detalles.push({ campo: 'alcance', mensaje: 'Debe ser venta, categoria o producto' });
  }

  // El alcance decide cuál referencia es obligatoria; la otra se ignora.
  let categoriaId = null;
  let productoId = null;
  if (alcance === 'categoria') {
    if (!esEnteroPositivo(cuerpo.categoriaId)) {
      detalles.push({ campo: 'categoriaId', mensaje: 'Con alcance categoria, la categoría es obligatoria' });
    } else {
      categoriaId = cuerpo.categoriaId;
    }
  }
  if (alcance === 'producto') {
    if (!esEnteroPositivo(cuerpo.productoId)) {
      detalles.push({ campo: 'productoId', mensaje: 'Con alcance producto, el producto es obligatorio' });
    } else {
      productoId = cuerpo.productoId;
    }
  }

  const vigenteDesde = cuerpo.vigenteDesde ?? null;
  const vigenteHasta = cuerpo.vigenteHasta ?? null;
  if (vigenteDesde !== null && !esFecha(vigenteDesde)) {
    detalles.push({ campo: 'vigenteDesde', mensaje: 'Debe ser una fecha AAAA-MM-DD' });
  }
  if (vigenteHasta !== null && !esFecha(vigenteHasta)) {
    detalles.push({ campo: 'vigenteHasta', mensaje: 'Debe ser una fecha AAAA-MM-DD' });
  } else if (vigenteDesde && vigenteHasta && esFecha(vigenteDesde) && vigenteHasta < vigenteDesde) {
    detalles.push({ campo: 'vigenteHasta', mensaje: 'No puede ser anterior a vigenteDesde' });
  }

  if (detalles.length > 0) throw errorValidacion(detalles);
  return { nombre, porcentaje, alcance, categoriaId, productoId, vigenteDesde, vigenteHasta };
};

const leerBooleanoConsulta = (valor, campo, detalles) => {
  if (valor === undefined) return undefined;
  if (valor === 'true') return true;
  if (valor === 'false') return false;
  detalles.push({ campo, mensaje: 'Debe ser true o false' });
  return undefined;
};

const leerFiltros = (req) => {
  const { buscar, alcance, activo, soloVigentes, productoId, categoriaId, pagina, limite } = req.query;
  const detalles = [];
  const filtros = { pagina: 1, limite: 20 };

  if (buscar !== undefined) {
    if (typeof buscar !== 'string' || buscar.trim().length > 100) {
      detalles.push({ campo: 'buscar', mensaje: 'Debe ser un texto de máximo 100 caracteres' });
    } else if (buscar.trim() !== '') {
      filtros.buscar = buscar.trim();
    }
  }
  if (alcance !== undefined) {
    if (!ALCANCES.includes(alcance)) detalles.push({ campo: 'alcance', mensaje: 'Debe ser venta, categoria o producto' });
    else filtros.alcance = alcance;
  }
  filtros.activo = leerBooleanoConsulta(activo, 'activo', detalles);
  filtros.soloVigentes = leerBooleanoConsulta(soloVigentes, 'soloVigentes', detalles) ?? false;

  for (const [campo, valor] of [['productoId', productoId], ['categoriaId', categoriaId]]) {
    if (valor === undefined) continue;
    filtros[campo] = enteroPositivo(valor);
    if (filtros[campo] === null) detalles.push({ campo, mensaje: 'Debe ser un número entero positivo' });
  }

  if (pagina !== undefined) {
    filtros.pagina = enteroPositivo(pagina);
    if (filtros.pagina === null) detalles.push({ campo: 'pagina', mensaje: 'Debe ser un número entero mayor o igual a 1' });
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

// GET /api/descuentos
export const listarDescuentos = async (req, res, next) => {
  try {
    const filtros = leerFiltros(req);
    // Quien no gestiona descuentos (el empleado) solo ve los que puede usar en el POS.
    filtros.soloParaPos = !tienePermiso(req, 'descuentos:gestionar');
    const { data, meta } = await descuentosService.listarDescuentos(filtros);
    return res.status(200).json({ data, meta });
  } catch (error) {
    return responderError(error, res, next);
  }
};

// GET /api/descuentos/:id
export const obtenerDescuento = async (req, res, next) => {
  try {
    const descuento = await descuentosService.obtenerDescuento(leerId(req));
    return res.status(200).json({ data: descuento });
  } catch (error) {
    return responderError(error, res, next);
  }
};

// POST /api/descuentos
export const crearDescuento = async (req, res, next) => {
  try {
    const datos = leerDescuento(req);
    const descuento = await descuentosService.crearDescuento(datos, { usuarioId: req.usuario.id });
    return res.status(201).json({ data: descuento });
  } catch (error) {
    return responderError(error, res, next);
  }
};

// PUT /api/descuentos/:id
export const actualizarDescuento = async (req, res, next) => {
  try {
    const id = leerId(req);
    const datos = leerDescuento(req);
    const descuento = await descuentosService.actualizarDescuento(id, datos);
    return res.status(200).json({ data: descuento });
  } catch (error) {
    return responderError(error, res, next);
  }
};

// PATCH /api/descuentos/:id/estado
export const cambiarEstadoDescuento = async (req, res, next) => {
  try {
    const id = leerId(req);
    const activo = esObjeto(req.body) ? req.body.activo : undefined;
    if (typeof activo !== 'boolean') {
      throw errorValidacion([{ campo: 'activo', mensaje: 'Debe ser true o false' }]);
    }
    const descuento = await descuentosService.cambiarEstadoDescuento(id, activo);
    return res.status(200).json({ data: descuento });
  } catch (error) {
    return responderError(error, res, next);
  }
};

// GET /api/parametros/descuento-maximo
export const obtenerTope = async (req, res, next) => {
  try {
    return res.status(200).json({ data: { porcentaje: await descuentosService.obtenerTope() } });
  } catch (error) {
    return responderError(error, res, next);
  }
};

// PUT /api/parametros/descuento-maximo
export const cambiarTope = async (req, res, next) => {
  try {
    const porcentaje = esObjeto(req.body) ? req.body.porcentaje : undefined;
    if (
      typeof porcentaje !== 'number' ||
      !Number.isFinite(porcentaje) ||
      porcentaje < 0 ||
      porcentaje > 100 ||
      !tieneDosDecimales(porcentaje)
    ) {
      throw errorValidacion([
        { campo: 'porcentaje', mensaje: 'Debe ser un número de 0 a 100, con máximo 2 decimales' },
      ]);
    }
    await descuentosService.cambiarTope(porcentaje);
    return res.status(200).json({ data: { porcentaje } });
  } catch (error) {
    return responderError(error, res, next);
  }
};
