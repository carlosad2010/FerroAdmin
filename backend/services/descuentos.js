import { pool } from '../config/db.js';
import { ErrorApi } from './productos.js';

// Descuentos parametrizables y tope máximo (T41, CONTRATO_API.md §5.8).
// No conoce req ni res: recibe datos ya validados y devuelve objetos del contrato.

const CLAVE_TOPE = 'descuento_maximo_pct';
const TOPE_POR_DEFECTO = 10;

// "Hoy" en hora de Colombia: un descuento vence al final del día en Bogotá, no en UTC.
const HOY_COLOMBIA = "(now() AT TIME ZONE 'America/Bogota')::date";

// Condición SQL de "vigente hoy": las fechas vacías no limitan.
const VIGENTE = `(d.vigente_desde IS NULL OR d.vigente_desde <= ${HOY_COLOMBIA})
  AND (d.vigente_hasta IS NULL OR d.vigente_hasta >= ${HOY_COLOMBIA})`;

// Las fechas se devuelven como texto AAAA-MM-DD: pg convierte DATE a un Date de
// JavaScript en la zona del servidor, y eso puede correr el día.
const COLUMNAS = `
  d.id,
  d.nombre,
  d.porcentaje,
  d.alcance,
  d.activo,
  to_char(d.vigente_desde, 'YYYY-MM-DD') AS vigente_desde,
  to_char(d.vigente_hasta, 'YYYY-MM-DD') AS vigente_hasta,
  d.creado_en,
  d.actualizado_en,
  c.id AS categoria_id,
  c.nombre AS categoria_nombre,
  p.id AS producto_id,
  p.nombre AS producto_nombre,
  u.id AS creado_por_id,
  u.nombre AS creado_por_nombre
`;

const JOINS = `
  LEFT JOIN categorias c ON c.id = d.categoria_id
  LEFT JOIN productos p ON p.id = d.producto_id
  LEFT JOIN usuarios u ON u.id = d.creado_por
`;

// Fila de la BD -> objeto Descuento del contrato (§5.1).
const aDescuento = (fila) => ({
  id: fila.id,
  nombre: fila.nombre,
  porcentaje: Number(fila.porcentaje),
  alcance: fila.alcance,
  categoria: fila.categoria_id === null ? null : { id: fila.categoria_id, nombre: fila.categoria_nombre },
  producto: fila.producto_id === null ? null : { id: fila.producto_id, nombre: fila.producto_nombre },
  vigenteDesde: fila.vigente_desde,
  vigenteHasta: fila.vigente_hasta,
  activo: fila.activo,
  creadoPor: fila.creado_por_id === null ? null : { id: fila.creado_por_id, nombre: fila.creado_por_nombre },
  creadoEn: fila.creado_en,
  actualizadoEn: fila.actualizado_en,
});

const escaparLike = (texto) => texto.replace(/[\\%_]/g, '\\$&');

const noEncontrado = () => new ErrorApi(404, 'NO_ENCONTRADO', 'El descuento no existe');

const errorCampo = (campo, mensaje) =>
  new ErrorApi(400, 'VALIDACION', 'Hay campos con errores', [{ campo, mensaje }]);

// ---------- Tope máximo ----------

/** Lee el tope de descuento (porcentaje). Si el parámetro no existe, vale 10 (§5.8). */
export const obtenerTope = async (cliente = pool) => {
  const resultado = await cliente.query('SELECT valor FROM parametros WHERE clave = $1', [CLAVE_TOPE]);
  if (resultado.rows.length === 0) return TOPE_POR_DEFECTO;
  const tope = Number(resultado.rows[0].valor);
  return Number.isFinite(tope) ? tope : TOPE_POR_DEFECTO;
};

/** Cambia el tope. No modifica los descuentos ya creados (§5.8). */
export const cambiarTope = async (porcentaje) => {
  await pool.query(
    `INSERT INTO parametros (clave, valor, actualizado_en)
     VALUES ($1, $2, now())
     ON CONFLICT (clave) DO UPDATE SET valor = EXCLUDED.valor, actualizado_en = now()`,
    [CLAVE_TOPE, String(porcentaje)]
  );
  return porcentaje;
};

const comprobarTope = async (cliente, porcentaje) => {
  const tope = await obtenerTope(cliente);
  if (porcentaje > tope) {
    throw errorCampo('porcentaje', `No puede superar el tope de descuento (${tope} %)`);
  }
};

// Traduce los errores de PostgreSQL de crear y editar.
const traducirErrorEscritura = (error) => {
  if (error.code === '23505') {
    return new ErrorApi(409, 'CONFLICTO', 'Ya existe un descuento con ese nombre');
  }
  if (error.code === '23503' && error.constraint?.includes('producto')) {
    return errorCampo('productoId', 'El producto no existe');
  }
  if (error.code === '23503' && error.constraint?.includes('categoria')) {
    return errorCampo('categoriaId', 'La categoría no existe');
  }
  return error;
};

// ---------- Consultas ----------

/**
 * GET /api/descuentos. `soloParaPos` = true para quien no gestiona descuentos:
 * solo activos, vigentes y sin superar el tope, sin importar los filtros que mande.
 */
export const listarDescuentos = async ({
  buscar,
  alcance,
  activo,
  soloVigentes = false,
  productoId,
  categoriaId,
  pagina,
  limite,
  soloParaPos = false,
}) => {
  const condiciones = [];
  const valores = [];

  if (soloParaPos) {
    condiciones.push('d.activo', VIGENTE);
    valores.push(await obtenerTope());
    condiciones.push(`d.porcentaje <= $${valores.length}`);
  } else {
    if (activo !== undefined) {
      valores.push(activo);
      condiciones.push(`d.activo = $${valores.length}`);
    }
    if (soloVigentes) condiciones.push(VIGENTE);
  }

  if (buscar) {
    valores.push(`%${escaparLike(buscar)}%`);
    condiciones.push(`d.nombre ILIKE $${valores.length} ESCAPE '\\'`);
  }
  if (alcance !== undefined) {
    valores.push(alcance);
    condiciones.push(`d.alcance = $${valores.length}`);
  }

  // Con productoId: los de ese producto, los de su categoría y los de toda la venta.
  if (productoId !== undefined) {
    valores.push(productoId);
    const n = valores.length;
    condiciones.push(`(d.alcance = 'venta'
      OR d.producto_id = $${n}
      OR d.categoria_id = (SELECT categoria_id FROM productos WHERE id = $${n}))`);
  }
  // Con categoriaId: los de esa categoría y los de toda la venta.
  if (categoriaId !== undefined) {
    valores.push(categoriaId);
    condiciones.push(`(d.alcance = 'venta' OR d.categoria_id = $${valores.length})`);
  }

  const where = condiciones.length ? `WHERE ${condiciones.join(' AND ')}` : '';

  const conteo = await pool.query(`SELECT COUNT(*)::int AS total FROM descuentos d ${where}`, valores);
  const total = conteo.rows[0].total;

  const resultado = await pool.query(
    `SELECT ${COLUMNAS}
     FROM descuentos d
     ${JOINS}
     ${where}
     ORDER BY lower(d.nombre) ASC, d.id ASC
     LIMIT $${valores.length + 1} OFFSET $${valores.length + 2}`,
    [...valores, limite, (pagina - 1) * limite]
  );

  return {
    data: resultado.rows.map(aDescuento),
    meta: { total, pagina, limite, totalPaginas: Math.ceil(total / limite) },
  };
};

const leerDescuento = async (cliente, id) => {
  const resultado = await cliente.query(`SELECT ${COLUMNAS} FROM descuentos d ${JOINS} WHERE d.id = $1`, [id]);
  if (resultado.rows.length === 0) throw noEncontrado();
  return aDescuento(resultado.rows[0]);
};

export const obtenerDescuento = async (id) => leerDescuento(pool, id);

/** POST /api/descuentos. Nace activo. */
export const crearDescuento = async (
  { nombre, porcentaje, alcance, categoriaId, productoId, vigenteDesde, vigenteHasta },
  { usuarioId = null } = {}
) => {
  await comprobarTope(pool, porcentaje);

  let id;
  try {
    const resultado = await pool.query(
      `INSERT INTO descuentos (nombre, porcentaje, alcance, categoria_id, producto_id,
                               vigente_desde, vigente_hasta, creado_por)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING id`,
      [nombre, porcentaje, alcance, categoriaId, productoId, vigenteDesde, vigenteHasta, usuarioId]
    );
    id = resultado.rows[0].id;
  } catch (error) {
    throw traducirErrorEscritura(error);
  }
  return leerDescuento(pool, id);
};

/** PUT /api/descuentos/:id. Reemplaza los mismos campos del POST. */
export const actualizarDescuento = async (
  id,
  { nombre, porcentaje, alcance, categoriaId, productoId, vigenteDesde, vigenteHasta }
) => {
  await comprobarTope(pool, porcentaje);

  let resultado;
  try {
    resultado = await pool.query(
      `UPDATE descuentos
       SET nombre = $1, porcentaje = $2, alcance = $3, categoria_id = $4, producto_id = $5,
           vigente_desde = $6, vigente_hasta = $7, actualizado_en = now()
       WHERE id = $8`,
      [nombre, porcentaje, alcance, categoriaId, productoId, vigenteDesde, vigenteHasta, id]
    );
  } catch (error) {
    throw traducirErrorEscritura(error);
  }
  if (resultado.rowCount === 0) throw noEncontrado();
  return leerDescuento(pool, id);
};

/** PATCH /api/descuentos/:id/estado. Los descuentos no se borran: se inactivan. */
export const cambiarEstadoDescuento = async (id, activo) => {
  const resultado = await pool.query(
    'UPDATE descuentos SET activo = $1, actualizado_en = now() WHERE id = $2',
    [activo, id]
  );
  if (resultado.rowCount === 0) throw noEncontrado();
  return leerDescuento(pool, id);
};

// ---------- Para las ventas (T48) ----------

/**
 * Lee los descuentos pedidos en una venta, dentro de su transacción, con un
 * campo `vigente` calculado en hora de Colombia. Devuelve un Map id -> descuento.
 */
export const leerDescuentosParaVenta = async (cliente, ids) => {
  if (ids.length === 0) return new Map();
  const resultado = await cliente.query(
    `SELECT d.id, d.nombre, d.porcentaje, d.alcance, d.categoria_id, d.producto_id, d.activo,
            (${VIGENTE}) AS vigente
     FROM descuentos d
     WHERE d.id = ANY($1::int[])`,
    [ids]
  );
  return new Map(
    resultado.rows.map((fila) => [
      fila.id,
      {
        id: fila.id,
        nombre: fila.nombre,
        porcentaje: Number(fila.porcentaje),
        alcance: fila.alcance,
        categoriaId: fila.categoria_id,
        productoId: fila.producto_id,
        activo: fila.activo,
        vigente: fila.vigente,
      },
    ])
  );
};
