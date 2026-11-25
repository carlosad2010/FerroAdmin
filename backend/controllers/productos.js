import * as productosService from '../services/productos.js';
import { ErrorApi } from '../services/productos.js';
import {
  almacenarImagen,
  eliminarImagenAlmacenada,
  rutaDeImagenAlmacenada,
} from '../services/imagenes.js';

// Controladores de productos (CONTRATO_API.md §5.5).
// Leen req, validan la entrada (§5.2), llaman al servicio y responden con el
// formato del §3. Los errores no previstos pasan al manejador global (500).

const ENTERO_MAX = 2147483647; // Límite de INT en PostgreSQL
const PRECIO_MAX = 9999999999.99; // Límite de NUMERIC(12,2)
const ORDENES = ['nombre', 'precio', 'stock', 'creadoEn'];
const DIRECCIONES = ['asc', 'desc'];
const TARIFAS_IVA = [0, 5, 19]; // §5.2 (T39)
const ESTADOS_STOCK = ['disponible', 'bajo', 'agotado']; // §5.5 (T32)

const errorValidacion = (detalles) =>
  new ErrorApi(400, 'VALIDACION', 'Hay campos con errores', detalles);

// Convierte un ErrorApi en la respuesta del §3.2; el resto va al manejador global.
const responderError = (error, res, next) => {
  if (!(error instanceof ErrorApi)) return next(error);

  const cuerpo = { codigo: error.codigo, mensaje: error.message };
  if (error.detalles) cuerpo.detalles = error.detalles;
  return res.status(error.status).json({ error: cuerpo });
};

// ---------- Validaciones ----------

// Devuelve el entero de un texto como "15", o null si no es un entero positivo válido.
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

const esObjeto = (valor) =>
  valor !== null && typeof valor === 'object' && !Array.isArray(valor);

// En multipart/form-data todo llega como texto: se convierte a número o booleano
// para validar igual que en JSON. Un campo vacío ("") cuenta como no enviado,
// salvo proveedorId, donde "" o "null" quitan el proveedor.
const aNumero = (valor) => (valor === undefined || valor === '' ? undefined : Number(valor));
const aBooleano = (valor) => {
  if (valor === 'true') return true;
  if (valor === 'false') return false;
  return valor === undefined || valor === '' ? undefined : valor;
};
const aProveedor = (valor) => {
  if (valor === undefined) return undefined;
  if (valor === '' || valor === 'null') return null;
  return Number(valor);
};

const cuerpoDe = (req) => {
  const entrada = esObjeto(req.body) ? req.body : {};
  if (!req.file) return entrada;
  return {
    ...entrada,
    categoriaId: Number(entrada.categoriaId),
    precio: Number(entrada.precio),
    stock: Number(entrada.stock),
    tarifaIva: aNumero(entrada.tarifaIva),
    proveedorId: aProveedor(entrada.proveedorId),
    activo: aBooleano(entrada.activo),
  };
};

/**
 * Valida los campos de POST y PUT (§5.2). Los campos que genera el servidor
 * (id, creadoEn, actualizadoEn) se ignoran si vienen en el cuerpo.
 * Los opcionales (tarifaIva, proveedorId, activo) quedan undefined si no vienen:
 * en el POST el servicio pone los valores por defecto y en el PUT se conservan.
 * `activo` solo se acepta en el PUT.
 */
const leerProducto = (req, { esEdicion = false } = {}) => {
  const cuerpo = cuerpoDe(req);
  const detalles = [];

  const nombre = typeof cuerpo.nombre === 'string' ? cuerpo.nombre.trim() : '';
  if (cuerpo.nombre === undefined || cuerpo.nombre === null) {
    detalles.push({ campo: 'nombre', mensaje: 'El nombre es obligatorio' });
  } else if (typeof cuerpo.nombre !== 'string') {
    detalles.push({ campo: 'nombre', mensaje: 'Debe ser un texto' });
  } else if (nombre.length < 2 || nombre.length > 120) {
    detalles.push({ campo: 'nombre', mensaje: 'Debe tener entre 2 y 120 caracteres' });
  }

  const { categoriaId, precio, stock, tarifaIva, proveedorId, activo } = cuerpo;

  if (categoriaId === undefined || categoriaId === null) {
    detalles.push({ campo: 'categoriaId', mensaje: 'La categoría es obligatoria' });
  } else if (!Number.isInteger(categoriaId) || categoriaId < 1 || categoriaId > ENTERO_MAX) {
    detalles.push({ campo: 'categoriaId', mensaje: 'Debe ser un número entero positivo' });
  }

  if (precio === undefined || precio === null) {
    detalles.push({ campo: 'precio', mensaje: 'El precio es obligatorio' });
  } else if (typeof precio !== 'number' || !Number.isFinite(precio) || precio < 0) {
    detalles.push({ campo: 'precio', mensaje: 'Debe ser un número mayor o igual a 0' });
  } else if (Number(precio.toFixed(2)) !== precio) {
    detalles.push({ campo: 'precio', mensaje: 'Debe tener máximo 2 decimales' });
  } else if (precio > PRECIO_MAX) {
    detalles.push({ campo: 'precio', mensaje: 'El precio es demasiado grande' });
  }

  // T39: tarifa de IVA opcional, 0, 5 o 19.
  if (tarifaIva !== undefined && !TARIFAS_IVA.includes(tarifaIva)) {
    detalles.push({ campo: 'tarifaIva', mensaje: 'Debe ser 0, 5 o 19' });
  }

  if (stock === undefined || stock === null) {
    detalles.push({ campo: 'stock', mensaje: 'El stock es obligatorio' });
  } else if (!Number.isInteger(stock) || stock < 0) {
    detalles.push({ campo: 'stock', mensaje: 'Debe ser un número entero mayor o igual a 0' });
  } else if (stock > ENTERO_MAX) {
    detalles.push({ campo: 'stock', mensaje: 'El stock es demasiado grande' });
  }

  // T39: proveedor habitual opcional; null lo quita.
  if (
    proveedorId !== undefined &&
    proveedorId !== null &&
    (!Number.isInteger(proveedorId) || proveedorId < 1 || proveedorId > ENTERO_MAX)
  ) {
    detalles.push({ campo: 'proveedorId', mensaje: 'Debe ser un número entero positivo o null' });
  }

  // T39: activo solo en el PUT.
  if (esEdicion && activo !== undefined && typeof activo !== 'boolean') {
    detalles.push({ campo: 'activo', mensaje: 'Debe ser true o false' });
  }

  if (detalles.length > 0) throw errorValidacion(detalles);
  return {
    nombre,
    categoriaId,
    precio,
    tarifaIva,
    stock,
    proveedorId,
    ...(esEdicion ? { activo } : {}),
  };
};

/**
 * Valida la imagen enviada como URL (§5.2 y §11.2). Devuelve:
 * undefined si no vino, null si vino vacía o null, o la URL limpia.
 */
const leerImagenUrl = (req) => {
  const original = esObjeto(req.body) ? req.body.imagenUrl : undefined;
  if (original === undefined) return undefined;
  if (original === null) return null;
  if (typeof original === 'string' && original.trim() === '') return null;

  if (typeof original !== 'string' || original.length > 2048) {
    throw errorValidacion([
      { campo: 'imagenUrl', mensaje: 'La URL debe tener máximo 2048 caracteres' },
    ]);
  }
  const imagenUrl = original.trim();
  let url;
  try {
    url = new URL(imagenUrl);
  } catch {
    throw errorValidacion([{ campo: 'imagenUrl', mensaje: 'Escribe una URL válida' }]);
  }
  if (!['http:', 'https:'].includes(url.protocol)) {
    throw errorValidacion([
      { campo: 'imagenUrl', mensaje: 'La URL debe comenzar con http o https' },
    ]);
  }
  return imagenUrl;
};

const comprobarUnaSolaImagen = (req, imagenUrl) => {
  if (req.file && imagenUrl) {
    throw errorValidacion([
      { campo: 'imagenUrl', mensaje: 'Elige una URL o un archivo, no ambos' },
    ]);
  }
};

// Borra de Supabase Storage una imagen que ya no se usa. Si la URL no es de
// nuestro almacenamiento (una URL externa o un archivo del frontend), no hace nada.
// Un fallo aquí no deshace el cambio ya guardado: solo queda en el log.
const borrarImagenSiEsNuestra = async (url) => {
  const ruta = url ? rutaDeImagenAlmacenada(url) : null;
  if (!ruta) return;
  try {
    await eliminarImagenAlmacenada(ruta);
  } catch (error) {
    console.error('No se pudo borrar la imagen anterior de Supabase Storage:', error.message);
  }
};

const leerCantidad = (req) => {
  const cantidad = esObjeto(req.body) ? req.body.cantidad : undefined;
  let mensaje = null;

  if (cantidad === undefined || cantidad === null) {
    mensaje = 'La cantidad es obligatoria';
  } else if (!Number.isInteger(cantidad) || cantidad === 0) {
    mensaje = 'Debe ser un número entero distinto de 0';
  } else if (Math.abs(cantidad) > ENTERO_MAX) {
    mensaje = 'La cantidad es demasiado grande';
  }

  if (mensaje) throw errorValidacion([{ campo: 'cantidad', mensaje }]);
  return cantidad;
};

// Valida los parámetros de consulta de GET /api/productos y aplica los valores por defecto.
const leerFiltros = (req) => {
  const { buscar, categoriaId, estado, proveedorId, incluirInactivos, pagina, limite, orden, direccion } =
    req.query;
  const detalles = [];
  const filtros = { pagina: 1, limite: 20, orden: 'nombre', direccion: 'asc' };

  if (buscar !== undefined) {
    if (typeof buscar !== 'string' || buscar.trim().length > 100) {
      detalles.push({ campo: 'buscar', mensaje: 'Debe ser un texto de máximo 100 caracteres' });
    } else if (buscar.trim() !== '') {
      filtros.buscar = buscar.trim();
    }
  }

  if (categoriaId !== undefined) {
    filtros.categoriaId = enteroPositivo(categoriaId);
    if (filtros.categoriaId === null) {
      detalles.push({ campo: 'categoriaId', mensaje: 'Debe ser un número entero positivo' });
    }
  }

  // T32: filtro por estado del stock (agotado = 0, bajo = 1 a 5, disponible = 6 o más).
  if (estado !== undefined) {
    if (!ESTADOS_STOCK.includes(estado)) {
      detalles.push({ campo: 'estado', mensaje: `Debe ser uno de: ${ESTADOS_STOCK.join(', ')}` });
    } else {
      filtros.estado = estado;
    }
  }

  // T39: productos de un proveedor habitual.
  if (proveedorId !== undefined) {
    filtros.proveedorId = enteroPositivo(proveedorId);
    if (filtros.proveedorId === null) {
      detalles.push({ campo: 'proveedorId', mensaje: 'Debe ser un número entero positivo' });
    }
  }

  // T39: solo los administradores pueden ver los inactivos; para los demás se ignora.
  if (incluirInactivos !== undefined) {
    if (incluirInactivos !== 'true' && incluirInactivos !== 'false') {
      detalles.push({ campo: 'incluirInactivos', mensaje: 'Debe ser true o false' });
    } else {
      filtros.incluirInactivos =
        incluirInactivos === 'true' && req.usuario?.rol === 'administrador';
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

  if (orden !== undefined) {
    if (!ORDENES.includes(orden)) {
      detalles.push({ campo: 'orden', mensaje: `Debe ser uno de: ${ORDENES.join(', ')}` });
    } else {
      filtros.orden = orden;
    }
  }

  if (direccion !== undefined) {
    if (!DIRECCIONES.includes(direccion)) {
      detalles.push({ campo: 'direccion', mensaje: 'Debe ser asc o desc' });
    } else {
      filtros.direccion = direccion;
    }
  }

  if (detalles.length > 0) throw errorValidacion(detalles);
  return filtros;
};

const tienePermiso = (req, permiso) =>
  Array.isArray(req.usuario?.permisos) && req.usuario.permisos.includes(permiso);

// ---------- Controladores ----------

// GET /api/productos
export const listarProductos = async (req, res, next) => {
  try {
    const filtros = leerFiltros(req);
    const { data, meta } = await productosService.listarProductos(filtros);
    return res.status(200).json({ data, meta });
  } catch (error) {
    return responderError(error, res, next);
  }
};

// GET /api/productos/:id
export const obtenerProducto = async (req, res, next) => {
  try {
    const id = leerId(req);
    const producto = await productosService.obtenerProducto(id);
    return res.status(200).json({ data: producto });
  } catch (error) {
    return responderError(error, res, next);
  }
};

// POST /api/productos
export const crearProducto = async (req, res, next) => {
  let imagenSubida;
  try {
    const datos = leerProducto(req);
    const imagenUrl = leerImagenUrl(req);
    comprobarUnaSolaImagen(req, imagenUrl);

    if (req.file) imagenSubida = await almacenarImagen(req.file);
    const producto = await productosService.crearProducto(
      { ...datos, imagenUrl: imagenSubida?.publicUrl ?? imagenUrl ?? null },
      { usuarioId: req.usuario.id }
    );
    return res.status(201).json({ data: producto });
  } catch (error) {
    if (imagenSubida) await borrarImagenSiEsNuestra(imagenSubida.publicUrl);
    return responderError(error, res, next);
  }
};

// PUT /api/productos/:id (T39: IVA, proveedor, activo e imagen)
export const actualizarProducto = async (req, res, next) => {
  let imagenSubida;
  try {
    const id = leerId(req);
    const datos = leerProducto(req, { esEdicion: true });
    const imagenUrl = leerImagenUrl(req);
    comprobarUnaSolaImagen(req, imagenUrl);

    // Archivo → se sube primero; si después falla el UPDATE, se borra.
    if (req.file) imagenSubida = await almacenarImagen(req.file);
    const imagenNueva = imagenSubida ? imagenSubida.publicUrl : imagenUrl;

    const { producto, imagenAnterior } = await productosService.actualizarProducto(
      id,
      { ...datos, imagenUrl: imagenNueva },
      {
        usuarioId: req.usuario.id,
        puedeCambiarPrecio: tienePermiso(req, 'productos:precio'),
        puedeInactivar: tienePermiso(req, 'productos:eliminar'),
      }
    );

    // La imagen vieja se borra solo cuando el cambio ya quedó guardado.
    await borrarImagenSiEsNuestra(imagenAnterior);
    return res.status(200).json({ data: producto });
  } catch (error) {
    if (imagenSubida) await borrarImagenSiEsNuestra(imagenSubida.publicUrl);
    return responderError(error, res, next);
  }
};

// PATCH /api/productos/:id/stock
export const ajustarStock = async (req, res, next) => {
  try {
    const id = leerId(req);
    const cantidad = leerCantidad(req);
    const producto = await productosService.ajustarStock(id, cantidad, {
      usuarioId: req.usuario.id,
    });
    return res.status(200).json({ data: producto });
  } catch (error) {
    return responderError(error, res, next);
  }
};

// DELETE /api/productos/:id (T39: sin historia se elimina; con historia se inactiva)
export const eliminarProducto = async (req, res, next) => {
  try {
    const id = leerId(req);
    const resultado = await productosService.eliminarProducto(id, { usuarioId: req.usuario.id });
    if (resultado.eliminado) return res.sendStatus(204);
    return res.status(200).json({ data: resultado.producto });
  } catch (error) {
    return responderError(error, res, next);
  }
};
