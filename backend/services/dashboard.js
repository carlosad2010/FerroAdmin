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