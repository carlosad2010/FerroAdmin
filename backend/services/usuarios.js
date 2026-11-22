import { pool } from '../config/db.js';
import { registrarActividad } from './actividad.js';

const COLUMNAS_USUARIO = `
  id, nombre, email, rol,
  solicitud_admin AS "solicitudAdmin",
  activo,
  creado_en AS "creadoEn"
`;

const aUsuario = (fila) => ({
  id: fila.id,
  nombre: fila.nombre,
  email: fila.email,
  rol: fila.rol,
  solicitudAdmin: fila.solicitudAdmin,
  activo: fila.activo,
  creadoEn: fila.creadoEn,
});

export class ErrorApi extends Error {
  constructor(status, codigo, mensaje, detalles) {
    super(mensaje);
    this.status = status;
    this.codigo = codigo;
    this.detalles = detalles;
  }
}

const noEncontrado = () =>
  new ErrorApi(404, 'NO_ENCONTRADO', 'El usuario no existe');

const conflicto = (mensaje) =>
  new ErrorApi(409, 'CONFLICTO', mensaje);

const solicitudInvalida = () =>
  new ErrorApi(409, 'TRANSICION_INVALIDA', 'La solicitud de administrador ya no está pendiente');

const escaparLike = (texto) => texto.replace(/[\\%_]/g, '\\$&');

export const listarUsuarios = async ({
  buscar,
  rol,
  activo,
  solicitud,
  pagina,
  limite,
}) => {
  const condiciones = [];
  const valores = [];

  if (buscar) {
    valores.push(`%${escaparLike(buscar)}%`);
    const parametro = `$${valores.length}`;
    condiciones.push(`(nombre ILIKE ${parametro} ESCAPE '\\' OR email ILIKE ${parametro} ESCAPE '\\')`);
  }
  if (rol !== undefined) {
    valores.push(rol);
    condiciones.push(`rol = $${valores.length}`);
  }
  if (activo !== undefined) {
    valores.push(activo);
    condiciones.push(`activo = $${valores.length}`);
  }
  if (solicitud !== undefined) {
    valores.push(solicitud);
    condiciones.push(`solicitud_admin = $${valores.length}`);
  }

  const where = condiciones.length ? `WHERE ${condiciones.join(' AND ')}` : '';
  const conteo = await pool.query(
    `SELECT COUNT(*)::int AS total FROM usuarios ${where}`,
    valores
  );
  const total = conteo.rows[0].total;
  const resultado = await pool.query(
    `SELECT ${COLUMNAS_USUARIO}
     FROM usuarios
     ${where}
     ORDER BY creado_en DESC, id DESC
     LIMIT $${valores.length + 1} OFFSET $${valores.length + 2}`,
    [...valores, limite, (pagina - 1) * limite]
  );

  return {
    data: resultado.rows.map(aUsuario),
    meta: {
      total,
      pagina,
      limite,
      totalPaginas: Math.ceil(total / limite),
    },
  };
};

const enTransaccion = async (operacion) => {
  const cliente = await pool.connect();
  try {
    await cliente.query('BEGIN');
    const resultado = await operacion(cliente);
    await cliente.query('COMMIT');
    return resultado;
  } catch (error) {
    try {
      await cliente.query('ROLLBACK');
    } catch (errorRollback) {
      console.error('No se pudo revertir la transacción de gestión de usuarios:', errorRollback.message);
    }
    throw error;
  } finally {
    cliente.release();
  }
};

// Locks the active-admin set in a fixed order to serialize changes to the last admin.
const bloquearAdministradoresActivos = async (cliente, actorId) => {
  const resultado = await cliente.query(
    `SELECT id
     FROM usuarios
     WHERE rol = 'administrador' AND activo = true
     ORDER BY id
     FOR UPDATE`
  );
  const administradores = resultado.rows;

  if (!administradores.some((administrador) => administrador.id === actorId)) {
    throw new ErrorApi(403, 'SIN_PERMISO', 'No tienes permiso para realizar esta acción');
  }
  return administradores;
};

const obtenerUsuarioBloqueado = async (cliente, id) => {
  const resultado = await cliente.query(
    `SELECT ${COLUMNAS_USUARIO}
     FROM usuarios
     WHERE id = $1
     FOR UPDATE`,
    [id]
  );
  return resultado.rows[0] ?? null;
};

const actualizarUsuario = async (cliente, consulta, valores) => {
  const resultado = await cliente.query(consulta, valores);
  if (resultado.rows.length === 0) throw noEncontrado();
  return aUsuario(resultado.rows[0]);
};

const comprobarUltimoAdministradorActivo = (usuario, administradoresActivos, rol, activo) => {
  const dejaDeSerAdministradorActivo = usuario.rol === 'administrador'
    && usuario.activo
    && (rol !== 'administrador' || activo !== true);

  if (dejaDeSerAdministradorActivo && administradoresActivos.length <= 1) {
    throw conflicto('Debe quedar al menos un administrador activo');
  }
};

export const cambiarRolUsuario = async ({ id, rol, actorId }) =>
  enTransaccion(async (cliente) => {
    const administradoresActivos = await bloquearAdministradoresActivos(cliente, actorId);
    const usuario = await obtenerUsuarioBloqueado(cliente, id);
    if (!usuario) throw noEncontrado();

    if (id === actorId && usuario.rol === 'administrador' && rol !== 'administrador') {
      throw conflicto('No puedes quitarte el rol de administrador');
    }
    if (usuario.rol === rol) return usuario;

    comprobarUltimoAdministradorActivo(
      usuario,
      administradoresActivos,
      rol,
      usuario.activo
    );

    const actualizado = await actualizarUsuario(
      cliente,
      `UPDATE usuarios
       SET rol = $2
       WHERE id = $1
       RETURNING ${COLUMNAS_USUARIO}`,
      [id, rol]
    );
    await registrarActividad({
      usuarioId: actorId,
      tipo: 'usuario_rol_cambiado',
      descripcion: `Cambió el rol de ${usuario.nombre} a ${rol}.`,
    }, cliente);
    return actualizado;
  });

export const cambiarEstadoUsuario = async ({ id, activo, actorId }) =>
  enTransaccion(async (cliente) => {
    const administradoresActivos = await bloquearAdministradoresActivos(cliente, actorId);
    const usuario = await obtenerUsuarioBloqueado(cliente, id);
    if (!usuario) throw noEncontrado();

    if (id === actorId && !activo) {
      throw conflicto('No puedes inactivar tu propia cuenta');
    }
    if (usuario.activo === activo) return usuario;

    comprobarUltimoAdministradorActivo(
      usuario,
      administradoresActivos,
      usuario.rol,
      activo
    );

    const actualizado = await actualizarUsuario(
      cliente,
      `UPDATE usuarios
       SET activo = $2
       WHERE id = $1
       RETURNING ${COLUMNAS_USUARIO}`,
      [id, activo]
    );
    await registrarActividad({
      usuarioId: actorId,
      tipo: 'usuario_estado_cambiado',
      descripcion: `${activo ? 'Activó' : 'Inactivó'} la cuenta de ${usuario.nombre}.`,
    }, cliente);
    return actualizado;
  });

export const resolverSolicitudAdmin = async ({ id, accion, actorId }) =>
  enTransaccion(async (cliente) => {
    const administradoresActivos = await bloquearAdministradoresActivos(cliente, actorId);
    const usuario = await obtenerUsuarioBloqueado(cliente, id);
    if (!usuario) throw noEncontrado();
    if (usuario.solicitudAdmin !== 'pendiente') throw solicitudInvalida();

    const rol = accion === 'aprobar' ? 'administrador' : 'empleado';
    const solicitudAdmin = accion === 'aprobar' ? 'aprobada' : 'rechazada';

    if (id === actorId && usuario.rol === 'administrador' && rol !== 'administrador') {
      throw conflicto('No puedes quitarte el rol de administrador');
    }
    comprobarUltimoAdministradorActivo(
      usuario,
      administradoresActivos,
      rol,
      usuario.activo
    );

    const actualizado = await actualizarUsuario(
      cliente,
      `UPDATE usuarios
       SET rol = $2, solicitud_admin = $3
       WHERE id = $1
       RETURNING ${COLUMNAS_USUARIO}`,
      [id, rol, solicitudAdmin]
    );
    await registrarActividad({
      usuarioId: actorId,
      tipo: 'solicitud_admin',
      descripcion: `${accion === 'aprobar' ? 'Aprobó' : 'Rechazó'} la solicitud de administrador de ${usuario.nombre}.`,
    }, cliente);
    return actualizado;
  });
