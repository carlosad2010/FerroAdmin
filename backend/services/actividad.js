import { pool } from '../config/db.js';

const TIPOS_ACTIVIDAD = new Set([
  'producto_creado',
  'producto_editado',
  'producto_inactivado',
  'stock_ajustado',
  'venta_registrada',
  'venta_anulada',
  'pedido_creado',
  'pedido_enviado',
  'pedido_cancelado',
  'pedido_cerrado',
  'ingreso_registrado',
  'ingreso_anulado',
  'usuario_rol_cambiado',
  'usuario_estado_cambiado',
  'solicitud_admin',
]);

const LIMITE_MAXIMO = 2147483647;

const aActividad = (fila) => ({
  id: fila.id,
  tipo: fila.tipo,
  descripcion: fila.descripcion,
  usuario: fila.usuario_id === null
    ? null
    : { id: fila.usuario_id, nombre: fila.usuario_nombre },
  creadoEn: fila.creado_en,
});

export const listarActividad = async (limite = 5) => {
  if (!Number.isInteger(limite) || limite < 1 || limite > 50) {
    throw new RangeError('El límite de actividad debe ser un entero entre 1 y 50');
  }

  const resultado = await pool.query(
    `SELECT a.id, a.tipo, a.descripcion, a.usuario_id,
            u.nombre AS usuario_nombre, a.creado_en
     FROM actividad a
     LEFT JOIN usuarios u ON u.id = a.usuario_id
     ORDER BY a.creado_en DESC, a.id DESC
     LIMIT $1`,
    [limite]
  );
  return resultado.rows.map(aActividad);
};

export const registrarActividad = async (
  { usuarioId = null, tipo, descripcion },
  cliente = pool
) => {
  if (usuarioId !== null
    && (!Number.isInteger(usuarioId) || usuarioId < 1 || usuarioId > LIMITE_MAXIMO)) {
    throw new TypeError('El usuario de la actividad debe ser un id entero positivo o null');
  }
  if (!TIPOS_ACTIVIDAD.has(tipo)) {
    throw new TypeError('El tipo de actividad no está reconocido');
  }
  if (typeof descripcion !== 'string' || descripcion.trim() === '') {
    throw new TypeError('La descripción de la actividad es obligatoria');
  }

  const resultado = await cliente.query(
    `WITH nueva_actividad AS (
       INSERT INTO actividad (usuario_id, tipo, descripcion)
       VALUES ($1, $2, $3)
       RETURNING id, usuario_id, tipo, descripcion, creado_en
     )
     SELECT a.id, a.tipo, a.descripcion, a.usuario_id,
            u.nombre AS usuario_nombre, a.creado_en
     FROM nueva_actividad a
     LEFT JOIN usuarios u ON u.id = a.usuario_id`,
    [usuarioId, tipo, descripcion]
  );
  return aActividad(resultado.rows[0]);
};
