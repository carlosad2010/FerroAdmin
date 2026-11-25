import { pool } from '../config/db.js';
import { registrarActividad } from './actividad.js';

// Lógica de negocio y SQL de productos (CONTRATO_API.md §5.5).
// Este archivo no conoce req ni res: recibe datos ya validados y devuelve
// objetos con la forma del contrato (camelCase), o lanza un ErrorApi.

// Error con el formato del §3.2. El controlador lo convierte en la respuesta HTTP.
export class ErrorApi extends Error {
  constructor(status, codigo, mensaje, detalles) {
    super(mensaje);
    this.status = status;
    this.codigo = codigo;
    this.detalles = detalles;
  }
}

// T39: además de la categoría, cada producto trae su tarifa de IVA, su proveedor
// habitual y si está activo. El nombre del proveedor es la razón social (empresa)
// o nombres y apellidos (persona natural).
const COLUMNAS = `
  p.id,
  p.nombre,
  p.imagen_url,
  p.precio,
  p.tarifa_iva,
  p.stock,
  p.activo,
  p.creado_en,
  p.actualizado_en,
  c.id AS categoria_id,
  c.nombre AS categoria_nombre,
  pr.id AS proveedor_id,
  COALESCE(pr.razon_social, concat_ws(' ', pr.nombres, pr.apellidos)) AS proveedor_nombre
`;

const JOINS = `
  LEFT JOIN categorias c ON c.id = p.categoria_id
  LEFT JOIN proveedores pr ON pr.id = p.proveedor_id
`;

// Lista fija de columnas ordenables: un nombre de columna no puede ir como $1.
const COLUMNAS_ORDEN = {
  nombre: 'lower(p.nombre)',
  precio: 'p.precio',
  stock: 'p.stock',
  creadoEn: 'p.creado_en',
};

// T32: condición SQL de cada estado, la misma regla que estadoDelStock y el correo de stock bajo.
// Lista fija: el texto sale de aquí, nunca del usuario.
const CONDICION_ESTADO = {
  agotado: 'p.stock = 0',
  bajo: 'p.stock BETWEEN 1 AND 5',
  disponible: 'p.stock >= 6',
};

// Regla oficial del estado del stock (§5.1 y §11.3).
const estadoDelStock = (stock) => {
  if (stock === 0) return 'agotado';
  if (stock <= 5) return 'bajo';
  return 'disponible';
};

// Fila de la BD (snake_case) -> objeto Producto del contrato (§5.1), en su orden.
// pg entrega NUMERIC como texto: precio se convierte a Number.
const aProducto = (fila) => ({
  id: fila.id,
  nombre: fila.nombre,
  categoria:
    fila.categoria_id === null
      ? null
      : { id: fila.categoria_id, nombre: fila.categoria_nombre },
  precio: Number(fila.precio),
  tarifaIva: fila.tarifa_iva,
  stock: fila.stock,
  estado: estadoDelStock(fila.stock),
  proveedor:
    fila.proveedor_id === null
      ? null
      : { id: fila.proveedor_id, nombre: fila.proveedor_nombre },
  activo: fila.activo,
  imagenUrl: fila.imagen_url,
  creadoEn: fila.creado_en,
  actualizadoEn: fila.actualizado_en,
});

// Escapa los comodines de LIKE para que "50%" busque el texto literal.
const escaparLike = (texto) => texto.replace(/[\\%_]/g, '\\$&');

const noEncontrado = () =>
  new ErrorApi(404, 'NO_ENCONTRADO', 'El producto no existe');

const sinPermiso = (mensaje) => new ErrorApi(403, 'SIN_PERMISO', mensaje);

const errorCampo = (campo, mensaje) =>
  new ErrorApi(400, 'VALIDACION', 'Hay campos con errores', [{ campo, mensaje }]);

// Traduce los errores de PostgreSQL de crear y actualizar a errores del contrato.
// Cualquier otro error se relanza y termina como 500 en el manejador global.
const traducirErrorEscritura = (error) => {
  if (error.code === '23505') {
    return new ErrorApi(409, 'CONFLICTO', 'Ya existe un producto con ese nombre');
  }
  if (error.code === '23503' && error.constraint?.includes('proveedor')) {
    return errorCampo('proveedorId', 'El proveedor no existe');
  }
  if (error.code === '23503') {
    return errorCampo('categoriaId', 'La categoría no existe');
  }
  return error;
};

// Ejecuta `trabajo(cliente)` dentro de una transacción y la cierra pase lo que pase.
const enTransaccion = async (trabajo) => {
  const cliente = await pool.connect();
  try {
    await cliente.query('BEGIN');
    const resultado = await trabajo(cliente);
    await cliente.query('COMMIT');
    return resultado;
  } catch (error) {
    await cliente.query('ROLLBACK');
    throw error;
  } finally {
    cliente.release();
  }
};

// Lee un producto con todas sus columnas usando el cliente dado (dentro o fuera de una transacción).
const leerProducto = async (cliente, id) => {
  const resultado = await cliente.query(
    `SELECT ${COLUMNAS} FROM productos p ${JOINS} WHERE p.id = $1`,
    [id]
  );
  if (resultado.rows.length === 0) throw noEncontrado();
  return aProducto(resultado.rows[0]);
};

// §5.2: si viene un proveedorId, debe ser un proveedor activo.
const comprobarProveedorActivo = async (cliente, proveedorId) => {
  if (proveedorId === null || proveedorId === undefined) return;
  const resultado = await cliente.query(
    'SELECT activo FROM proveedores WHERE id = $1',
    [proveedorId]
  );
  if (resultado.rows.length === 0) throw errorCampo('proveedorId', 'El proveedor no existe');
  if (!resultado.rows[0].activo) throw errorCampo('proveedorId', 'El proveedor está inactivo');
};

export const listarProductos = async ({
  buscar,
  categoriaId,
  estado,
  proveedorId,
  incluirInactivos = false,
  pagina,
  limite,
  orden,
  direccion,
}) => {
  const condiciones = [];
  const valores = [];

  // T39: los productos inactivos no salen en los listados, salvo que el
  // controlador lo permita (solo administradores con incluirInactivos=true).
  if (!incluirInactivos) condiciones.push('p.activo');

  if (buscar) {
    valores.push(`%${escaparLike(buscar)}%`);
    condiciones.push(`p.nombre ILIKE $${valores.length} ESCAPE '\\'`);
  }
  if (categoriaId !== undefined) {
    valores.push(categoriaId);
    condiciones.push(`p.categoria_id = $${valores.length}`);
  }
  if (estado !== undefined) {
    condiciones.push(CONDICION_ESTADO[estado]);
  }
  if (proveedorId !== undefined) {
    valores.push(proveedorId);
    condiciones.push(`p.proveedor_id = $${valores.length}`);
  }

  const where = condiciones.length ? `WHERE ${condiciones.join(' AND ')}` : '';
  const sentido = direccion === 'desc' ? 'DESC' : 'ASC';
  const columnaOrden = COLUMNAS_ORDEN[orden] ?? COLUMNAS_ORDEN.nombre;

  const conteo = await pool.query(
    `SELECT COUNT(*)::int AS total FROM productos p ${where}`,
    valores
  );
  const total = conteo.rows[0].total;

  // p.id desempata para que la paginación sea estable.
  const resultado = await pool.query(
    `SELECT ${COLUMNAS}
     FROM productos p
     ${JOINS}
     ${where}
     ORDER BY ${columnaOrden} ${sentido}, p.id ASC
     LIMIT $${valores.length + 1} OFFSET $${valores.length + 2}`,
    [...valores, limite, (pagina - 1) * limite]
  );

  return {
    data: resultado.rows.map(aProducto),
    meta: {
      total,
      pagina,
      limite,
      totalPaginas: Math.ceil(total / limite),
    },
  };
};

export const obtenerProducto = async (id) => leerProducto(pool, id);

export const crearProducto = async (
  { nombre, categoriaId, precio, tarifaIva = 19, stock, proveedorId = null, imagenUrl = null },
  { usuarioId = null } = {}
) =>
  enTransaccion(async (cliente) => {
    await comprobarProveedorActivo(cliente, proveedorId);

    let id;
    try {
      const resultado = await cliente.query(
        `INSERT INTO productos (nombre, categoria_id, precio, tarifa_iva, stock, proveedor_id, imagen_url)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING id`,
        [nombre, categoriaId, precio, tarifaIva, stock, proveedorId, imagenUrl]
      );
      id = resultado.rows[0].id;
    } catch (error) {
      throw traducirErrorEscritura(error);
    }

    await registrarActividad(
      { usuarioId, tipo: 'producto_creado', descripcion: `Creó el producto ${nombre}.` },
      cliente
    );
    return leerProducto(cliente, id);
  });

/**
 * PUT /api/productos/:id (T39). Reemplaza nombre, categoría, precio y stock.
 * `tarifaIva`, `proveedorId`, `activo` e `imagenUrl` son opcionales:
 * `undefined` = se conserva lo que tenía; `proveedorId: null` quita el proveedor;
 * `imagenUrl: null` quita la imagen.
 *
 * Devuelve { producto, imagenAnterior }: imagenAnterior es la URL que se dejó de
 * usar (o null), para que el controlador la borre de Supabase después del COMMIT.
 */
export const actualizarProducto = async (
  id,
  { nombre, categoriaId, precio, tarifaIva, stock, proveedorId, activo, imagenUrl },
  { usuarioId = null, puedeCambiarPrecio = false, puedeInactivar = false } = {}
) =>
  enTransaccion(async (cliente) => {
    // FOR UPDATE: nadie más cambia el producto mientras se comparan los valores actuales.
    const actual = await cliente.query(
      `SELECT precio, tarifa_iva, proveedor_id, activo, imagen_url
       FROM productos WHERE id = $1 FOR UPDATE`,
      [id]
    );
    if (actual.rows.length === 0) throw noEncontrado();
    const antes = actual.rows[0];

    // Permisos finos (§5.5): mandar los mismos valores no es un cambio.
    const cambiaPrecio = Number(antes.precio) !== precio;
    const cambiaIva = tarifaIva !== undefined && tarifaIva !== antes.tarifa_iva;
    if ((cambiaPrecio || cambiaIva) && !puedeCambiarPrecio) {
      throw sinPermiso('No tienes permiso para cambiar el precio o la tarifa de IVA del producto');
    }
    const cambiaActivo = activo !== undefined && activo !== antes.activo;
    if (cambiaActivo && !puedeInactivar) {
      throw sinPermiso('No tienes permiso para inactivar o reactivar el producto');
    }

    const proveedorFinal = proveedorId === undefined ? antes.proveedor_id : proveedorId;
    if (proveedorId !== undefined && proveedorId !== antes.proveedor_id) {
      await comprobarProveedorActivo(cliente, proveedorId);
    }

    const imagenFinal = imagenUrl === undefined ? antes.imagen_url : imagenUrl;

    try {
      await cliente.query(
        `UPDATE productos
         SET nombre = $1,
             categoria_id = $2,
             precio = $3,
             tarifa_iva = $4,
             stock = $5,
             proveedor_id = $6,
             activo = $7,
             imagen_url = $8,
             actualizado_en = now()
         WHERE id = $9`,
        [
          nombre,
          categoriaId,
          precio,
          tarifaIva ?? antes.tarifa_iva,
          stock,
          proveedorFinal,
          activo ?? antes.activo,
          imagenFinal,
          id,
        ]
      );
    } catch (error) {
      throw traducirErrorEscritura(error);
    }

    const inactivado = cambiaActivo && activo === false;
    await registrarActividad(
      {
        usuarioId,
        tipo: inactivado ? 'producto_inactivado' : 'producto_editado',
        descripcion: inactivado ? `Inactivó el producto ${nombre}.` : `Editó el producto ${nombre}.`,
      },
      cliente
    );

    const producto = await leerProducto(cliente, id);
    const imagenAnterior =
      antes.imagen_url && antes.imagen_url !== imagenFinal ? antes.imagen_url : null;
    return { producto, imagenAnterior };
  });

// Suma o resta stock en una sola consulta atómica (§5.5): si dos usuarios
// venden la última unidad a la vez, solo una de las dos actualizaciones pasa.
// T39: en la misma transacción registra el movimiento AJUSTE y la actividad.
export const ajustarStock = async (id, cantidad, { usuarioId = null } = {}) =>
  enTransaccion(async (cliente) => {
    let resultado;
    try {
      resultado = await cliente.query(
        `UPDATE productos
         SET stock = stock + $1, actualizado_en = now()
         WHERE id = $2 AND stock + $1 >= 0
         RETURNING nombre, stock`,
        [cantidad, id]
      );
    } catch (error) {
      // 22003: el resultado no cabe en un INT.
      if (error.code === '22003') {
        throw errorCampo('cantidad', 'El stock resultante es demasiado grande');
      }
      throw error;
    }

    if (resultado.rows.length === 0) {
      // No se actualizó ninguna fila: o el producto no existe, o no alcanza el stock.
      const existe = await cliente.query('SELECT 1 FROM productos WHERE id = $1', [id]);
      if (existe.rows.length === 0) throw noEncontrado();
      throw new ErrorApi(409, 'STOCK_INSUFICIENTE', 'No hay stock suficiente para registrar esa salida');
    }

    const { nombre, stock } = resultado.rows[0];
    await cliente.query(
      `INSERT INTO movimientos_inventario (producto_id, usuario_id, tipo_movimiento, cantidad, motivo)
       VALUES ($1, $2, 'AJUSTE', $3, 'Ajuste manual de stock')`,
      [id, usuarioId, cantidad]
    );
    await registrarActividad(
      {
        usuarioId,
        tipo: 'stock_ajustado',
        descripcion: `Ajustó el stock de ${nombre} en ${cantidad > 0 ? '+' : ''}${cantidad} (queda en ${stock}).`,
      },
      cliente
    );

    return leerProducto(cliente, id);
  });

/**
 * DELETE /api/productos/:id (T39).
 * Sin historia: se elimina y devuelve { eliminado: true }.
 * Con historia: se inactiva y devuelve { eliminado: false, producto }.
 *
 * Cuenta como historia todo lo que apunta al producto con ON DELETE RESTRICT:
 * ventas, pedidos e ingresos (§6.1), y también movimientos de inventario y
 * descuentos, porque con ellos el DELETE fallaría.
 */
export const eliminarProducto = async (id, { usuarioId = null } = {}) =>
  enTransaccion(async (cliente) => {
    const actual = await cliente.query(
      'SELECT nombre, activo FROM productos WHERE id = $1 FOR UPDATE',
      [id]
    );
    if (actual.rows.length === 0) throw noEncontrado();
    const { nombre, activo } = actual.rows[0];

    const historia = await cliente.query(
      `SELECT EXISTS (SELECT 1 FROM ventas_detalle WHERE producto_id = $1)
           OR EXISTS (SELECT 1 FROM pedidos_detalle WHERE producto_id = $1)
           OR EXISTS (SELECT 1 FROM ingresos_detalle WHERE producto_id = $1)
           OR EXISTS (SELECT 1 FROM movimientos_inventario WHERE producto_id = $1)
           OR EXISTS (SELECT 1 FROM descuentos WHERE producto_id = $1) AS tiene`,
      [id]
    );

    if (!historia.rows[0].tiene) {
      await cliente.query('DELETE FROM productos WHERE id = $1', [id]);
      return { eliminado: true };
    }

    if (activo) {
      await cliente.query(
        'UPDATE productos SET activo = false, actualizado_en = now() WHERE id = $1',
        [id]
      );
      await registrarActividad(
        { usuarioId, tipo: 'producto_inactivado', descripcion: `Inactivó el producto ${nombre}.` },
        cliente
      );
    }
    return { eliminado: false, producto: await leerProducto(cliente, id) };
  });
