import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { pool } from '../config/db.js';
import { obtenerPermisos } from '../config/permisos.js';

const aUsuario = (fila) => ({
  id: fila.id,
  nombre: fila.nombre,
  email: fila.email,
  rol: fila.rol,
  permisos: obtenerPermisos(fila.rol),
  solicitudAdmin: fila.solicitudAdmin,
  activo: fila.activo,
  creadoEn: fila.creadoEn,
});

export const registrarUsuario = async ({ nombre, email, password, esEmpleado }) => {
  const correo = email.trim().toLowerCase();
  const passwordHash = await bcrypt.hash(password, 10);

  const cliente = await pool.connect();
  try {
    await cliente.query('BEGIN');
    // Evita que dos registros simultáneos queden ambos como "primer usuario"
    await cliente.query('LOCK TABLE usuarios IN SHARE ROW EXCLUSIVE MODE');

    const existente = await cliente.query('SELECT id FROM usuarios WHERE email = $1', [correo]);
    if (existente.rows.length > 0) {
      const error = new Error('El correo ya está registrado');
      error.codigo = 'CONFLICTO';
      throw error;
    }

    const total = await cliente.query('SELECT COUNT(*)::int AS total FROM usuarios');
    const esPrimero = total.rows[0].total === 0;
    const rol = esPrimero ? 'administrador' : 'empleado';
    const solicitudAdmin = !esPrimero && !esEmpleado ? 'pendiente' : null;

    const resultado = await cliente.query(
      `INSERT INTO usuarios (nombre, email, password_hash, rol, es_empleado, solicitud_admin)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, nombre, email, rol, solicitud_admin AS "solicitudAdmin",
                 activo, creado_en AS "creadoEn"`,
      [nombre.trim(), correo, passwordHash, rol, esEmpleado, solicitudAdmin]
    );

    await cliente.query('COMMIT');
    return aUsuario(resultado.rows[0]);
  } catch (error) {
    await cliente.query('ROLLBACK');
    throw error;
  } finally {
    cliente.release();
  }
};

export const loginUsuario = async ({ email, password }) => {
  const query = `
    SELECT id, nombre, email, password_hash, rol,
           solicitud_admin AS "solicitudAdmin", activo, creado_en AS "creadoEn"
    FROM usuarios 
    WHERE email = $1
  `;
  const resultado = await pool.query(query, [email.toLowerCase()]);
  const usuario = resultado.rows[0];

  // Si no existe o la contraseña no coincide, lanzamos un error genérico de credenciales
  if (!usuario) {
    const error = new Error('Correo o clave incorrectos');
    error.codigo = 'CREDENCIALES_INVALIDAS';
    throw error;
  }

  const passwordValida = await bcrypt.compare(password, usuario.password_hash);
  if (!passwordValida) {
    const error = new Error('Correo o clave incorrectos');
    error.codigo = 'CREDENCIALES_INVALIDAS';
    throw error;
  }

  if (!usuario.activo) {
    const error = new Error('La cuenta está inactiva');
    error.codigo = 'CUENTA_INACTIVA';
    throw error;
  }

  // Generar JWT
  const token = jwt.sign(
    { sub: String(usuario.id) },
    process.env.JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRA || '8h' }
  );

  // Retornar datos del usuario (sin el hash) y el token
  return {
    usuario: aUsuario(usuario),
    token
  };
};

// El rol se consulta en cada petición para que sus cambios surtan efecto de inmediato.
export const obtenerUsuario = async (id) => {
  const resultado = await pool.query(
    `SELECT id, nombre, email, rol,
            solicitud_admin AS "solicitudAdmin", activo, creado_en AS "creadoEn"
     FROM usuarios
     WHERE id = $1`,
    [id]
  );
  return resultado.rows.length === 0 ? null : aUsuario(resultado.rows[0]);
};

// Correos de los administradores activos, para avisarles de una solicitud (T30).
export const listarCorreosAdministradores = async () => {
  const resultado = await pool.query(
    `SELECT email FROM usuarios WHERE rol = 'administrador' AND activo = TRUE ORDER BY id`
  );
  return resultado.rows.map((fila) => fila.email);
};