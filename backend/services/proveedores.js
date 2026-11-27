import { pool } from '../config/db.js';
import { ErrorApi } from './productos.js';

// Proveedores (T37, CONTRATO_API.md §5.10). No conoce req ni res:
// recibe datos ya validados y devuelve objetos del contrato (§5.1).

const COLUMNAS = `
  id, tipo_persona, tipo_documento, numero_documento, digito_verificacion,
  nombres, apellidos, razon_social, contacto, telefono, correo,
  direccion, ciudad, notas, activo, creado_en, actualizado_en
`;

// Nombre que se muestra y por el que se ordena: "nombres apellidos" o la razón social.

const NOMBRE_SQL = `COALESCE(razon_social, nombres || ' ' || apellidos)`;

const aProveedor = (fila) => ({
  id: fila.id,
  tipoPersona: fila.tipo_persona,
  tipoDocumento: fila.tipo_documento,
  numeroDocumento: fila.numero_documento,
  digitoVerificacion: fila.digito_verificacion,
  nombre: fila.tipo_persona === 'natural' ? `${fila.nombres} ${fila.apellidos}` : fila.razon_social,
  nombres: fila.nombres,
  apellidos: fila.apellidos,
  razonSocial: fila.razon_social,
  contacto: fila.contacto,
  telefono: fila.telefono,
  correo: fila.correo,
  direccion: fila.direccion,
  ciudad: fila.ciudad,
  notas: fila.notas,
  activo: fila.activo,
  creadoEn: fila.creado_en,
  actualizadoEn: fila.actualizado_en,
});

const noEncontrado = () => new ErrorApi(404, 'NO_ENCONTRADO', 'El proveedor no existe');

// Un % o _ escrito por el usuario no debe actuar como comodín del LIKE.
const escaparLike = (texto) => texto.replace(/[\\%_]/g, '\\$&');

// Traduce los errores de PostgreSQL de crear y editar.
const traducirErrorEscritura = (error) => {
  if (error.code === '23505') {
    return new ErrorApi(409, 'CONFLICTO', 'Ya existe un proveedor con ese tipo y número de documento');
  }
  return error;
};

// Los valores, en el orden de las columnas que se escriben (los usan crear y actualizar).
const camposEscritura = (v) => [
  v.tipoPersona,
  v.tipoDocumento,
  v.numeroDocumento,
  v.digitoVerificacion,
  v.nombres,
  v.apellidos,
  v.razonSocial,
  v.contacto,
  v.telefono,
  v.correo,
  v.direccion,
  v.ciudad,
  v.notas,
];

// ---------- Consultas ----------

/** GET /api/proveedores. `buscar` mira el nombre o el número de documento. */
export const listarProveedores = async ({ buscar, activo, tipoPersona, pagina, limite }) => {
  const condiciones = [];
  const valores = [];

  if (buscar) {
    valores.push(`%${escaparLike(buscar)}%`);
    const n = valores.length;
    condiciones.push(`(${NOMBRE_SQL} ILIKE $${n} ESCAPE '\\' OR numero_documento ILIKE $${n} ESCAPE '\\')`);
  }
  if (activo !== undefined) {
    valores.push(activo);
    condiciones.push(`activo = $${valores.length}`);
  }
  if (tipoPersona !== undefined) {
    valores.push(tipoPersona);
    condiciones.push(`tipo_persona = $${valores.length}`);
  }

  const where = condiciones.length ? `WHERE ${condiciones.join(' AND ')}` : '';

  const conteo = await pool.query(`SELECT COUNT(*)::int AS total FROM proveedores ${where}`, valores);
  const total = conteo.rows[0].total;

  const resultado = await pool.query(
    `SELECT ${COLUMNAS}
     FROM proveedores
     ${where}
     ORDER BY lower(${NOMBRE_SQL}) ASC, id ASC
     LIMIT $${valores.length + 1} OFFSET $${valores.length + 2}`,
    [...valores, limite, (pagina - 1) * limite]
  );

  return {
    data: resultado.rows.map(aProveedor),
    meta: { total, pagina, limite, totalPaginas: Math.ceil(total / limite) },
  };
};

/** GET /api/proveedores/:id */
export const obtenerProveedor = async (id) => {
  const resultado = await pool.query(`SELECT ${COLUMNAS} FROM proveedores WHERE id = $1`, [id]);
  if (resultado.rows.length === 0) throw noEncontrado();
  return aProveedor(resultado.rows[0]);
};

/** POST /api/proveedores. Nace activo. */
export const crearProveedor = async (valores) => {
  try {
    const resultado = await pool.query(
      `INSERT INTO proveedores (tipo_persona, tipo_documento, numero_documento, digito_verificacion,
                                nombres, apellidos, razon_social, contacto, telefono, correo,
                                direccion, ciudad, notas)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
       RETURNING ${COLUMNAS}`,
      camposEscritura(valores)
    );
    return aProveedor(resultado.rows[0]);
  } catch (error) {
    throw traducirErrorEscritura(error);
  }
};
/** PUT /api/proveedores/:id. Reemplaza los mismos campos que el POST. */
export const actualizarProveedor = async (id, valores) => {
  try {
    const resultado = await pool.query(
      `UPDATE proveedores SET
         tipo_persona = $1, tipo_documento = $2, numero_documento = $3, digito_verificacion = $4,
         nombres = $5, apellidos = $6, razon_social = $7, contacto = $8, telefono = $9, correo = $10,
         direccion = $11, ciudad = $12, notas = $13, actualizado_en = now()
       WHERE id = $14
       RETURNING ${COLUMNAS}`,
      [...camposEscritura(valores), id]
    );
    if (resultado.rows.length === 0) throw noEncontrado();
    return aProveedor(resultado.rows[0]);
  } catch (error) {
    throw traducirErrorEscritura(error);
  }
};

/** PATCH /api/proveedores/:id/estado. Los proveedores no se borran: se inactivan. */
export const cambiarEstadoProveedor = async (id, activo) => {
  const resultado = await pool.query(
    `UPDATE proveedores SET activo = $1, actualizado_en = now() WHERE id = $2 RETURNING ${COLUMNAS}`,
    [activo, id]
  );
  if (resultado.rows.length === 0) throw noEncontrado();
  return aProveedor(resultado.rows[0]);
};
