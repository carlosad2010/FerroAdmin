import { pool } from '../config/db.js';

// Contadores del inventario para las tarjetas del Dashboard (contrato §5.14, T31).
// Umbrales: agotado = 0 unidades, stock bajo = de 1 a 5, disponible = 6 o más.
export const obtenerResumen = async () => {
  const { rows } = await pool.query(
    `SELECT COUNT(*)::int                                AS total,
            COUNT(*) FILTER (WHERE stock >= 6)::int      AS en_stock,
            COUNT(*) FILTER (WHERE stock BETWEEN 1 AND 5)::int AS stock_bajo,
            COUNT(*) FILTER (WHERE stock = 0)::int       AS agotados
     FROM productos
     WHERE activo = true`
  );

  const fila = rows[0];
  return {
    totalProductos: fila.total,
    enStock: fila.en_stock,
    stockBajo: fila.stock_bajo,
    agotados: fila.agotados,
  };
};

// ---------- Reporte de ventas y ranking (T60, contrato §5.14) ----------

// Los días del periodo son días en hora de Colombia (§8.4): "hasta" incluye
// todo ese día. Mismo criterio que GET /api/ventas.
const RANGO = `v.creado_en >= ($1::date AT TIME ZONE 'America/Bogota')
               AND v.creado_en < (($2::date + 1) AT TIME ZONE 'America/Bogota')`;

// Cuántos vendedores trae el ranking (§5.14: los 5 primeros).
export const TAMANO_RANKING = 5;

/**
 * GET /api/dashboard/ventas.
 * @param {object} filtros
 * @param {string} filtros.desde  AAAA-MM-DD
 * @param {string} filtros.hasta  AAAA-MM-DD
 * @param {number|null} filtros.usuarioId  solo las ventas de ese vendedor (null = de todos).
 *   El controlador lo fija al propio usuario cuando no tiene ventas:ver_todas.
 *
 * Los totales cuentan solo las ventas registradas; las anuladas no suman,
 * pero `ventasAnuladas` dice cuántas hubo. El ranking es de toda la tienda
 * (no depende de usuarioId): lo ven todos los roles.
 */
export const obtenerReporteVentas = async ({ desde, hasta, usuarioId = null }) => {
  const valores = [desde, hasta];
  let delVendedor = '';
  if (usuarioId !== null) {
    valores.push(usuarioId);
    delVendedor = 'AND v.usuario_id = $3';
  }

  const [totales, ranking] = await Promise.all([
    pool.query(
      `SELECT COALESCE(SUM(v.total) FILTER (WHERE v.estado = 'registrada'), 0)::text AS total,
              COUNT(*) FILTER (WHERE v.estado = 'registrada')::int                AS numero,
              COUNT(*) FILTER (WHERE v.estado = 'anulada')::int                   AS anuladas
       FROM ventas v
       WHERE ${RANGO} ${delVendedor}`,
      valores
    ),
    pool.query(
      `SELECT u.id, u.nombre, COUNT(*)::int AS numero, SUM(v.total)::text AS total
       FROM ventas v
       JOIN usuarios u ON u.id = v.usuario_id
       WHERE ${RANGO} AND v.estado = 'registrada'
       GROUP BY u.id, u.nombre
       ORDER BY SUM(v.total) DESC, COUNT(*) DESC, u.nombre, u.id
       LIMIT ${TAMANO_RANKING}`,
      [desde, hasta]
    ),
  ]);

  // SUM de BIGINT llega como texto; los montos son pesos enteros (caben en Number).
  const fila = totales.rows[0];
  const totalVentas = Number(fila.total);

  return {
    periodo: { desde, hasta },
    totalVentas,
    numeroVentas: fila.numero,
    ticketPromedio: fila.numero === 0 ? 0 : Math.round(totalVentas / fila.numero),
    ventasAnuladas: fila.anuladas,
    ranking: ranking.rows.map((r, i) => ({
      posicion: i + 1,
      usuarioId: r.id,
      nombre: r.nombre,
      numeroVentas: r.numero,
      total: Number(r.total),
    })),
  };
};
