import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { pool } from '../config/db.js';
import { obtenerPermisos } from '../config/permisos.js';
import { requierePermiso, verificarToken } from '../middlewares/authMiddleware.js';
import { loginUsuario } from '../services/auth.js';
import { actualizarProducto, ErrorApi } from '../services/productos.js';

process.env.JWT_SECRET = 'secreto-t29-pruebas';

const queryOriginal = pool.query;

const conConsulta = async (consulta, ejecutar) => {
  pool.query = consulta;
  try {
    return await ejecutar();
  } finally {
    pool.query = queryOriginal;
  }
};

const crearRespuesta = () => ({
  statusCode: null,
  cuerpo: null,
  status(codigo) {
    this.statusCode = codigo;
    return this;
  },
  json(cuerpo) {
    this.cuerpo = cuerpo;
    return this;
  },
});

const verificar = async (sub, consulta) => {
  const req = {
    cookies: {
      ferro_token: jwt.sign({ sub: String(sub) }, process.env.JWT_SECRET),
    },
  };
  const res = crearRespuesta();
  let errorSiguiente;

  await conConsulta(consulta, () =>
    verificarToken(req, res, (error) => {
      errorSiguiente = error;
    })
  );

  return { req, res, errorSiguiente };
};

after(async () => {
  pool.query = queryOriginal;
  await pool.end();
});

test('la matriz asigna permisos por rol y falla de forma cerrada ante roles desconocidos', () => {
  assert.ok(obtenerPermisos('administrador').includes('productos:eliminar'));
  assert.ok(obtenerPermisos('empleado').includes('productos:editar'));
  assert.ok(!obtenerPermisos('empleado').includes('productos:eliminar'));
  assert.deepEqual(obtenerPermisos('desconocido'), []);
  assert.deepEqual(obtenerPermisos('toString'), []);
  assert.deepEqual(obtenerPermisos('__proto__'), []);
});

test('verificarToken carga el usuario actual desde la base en cada petición', async () => {
  let usuario = {
    id: 42,
    nombre: 'Ana',
    email: 'ana@ejemplo.com',
    rol: 'empleado',
    permisos: obtenerPermisos('empleado'),
    solicitudAdmin: null,
    activo: true,
    creadoEn: '2026-11-06T15:30:00.000Z',
  };
  let consultas = 0;

  const consulta = async (_sql, valores) => {
    consultas += 1;
    assert.deepEqual(valores, [42]);
    return { rows: [usuario] };
  };

  const primera = await verificar(42, consulta);
  assert.equal(primera.req.usuario.rol, 'empleado');
  assert.ok(!primera.req.usuario.permisos.includes('productos:eliminar'));

  usuario = { ...usuario, rol: 'administrador', permisos: obtenerPermisos('administrador') };
  const segunda = await verificar(42, consulta);
  assert.equal(segunda.req.usuario.rol, 'administrador');
  assert.ok(segunda.req.usuario.permisos.includes('productos:eliminar'));
  assert.equal(consultas, 2);
});

test('un usuario eliminado o un token sin un id válido responde 401', async () => {
  const eliminado = await verificar(42, async () => ({ rows: [] }));
  assert.equal(eliminado.res.statusCode, 401);
  assert.equal(eliminado.res.cuerpo.error.codigo, 'NO_AUTENTICADO');

  const req = { cookies: { ferro_token: jwt.sign({ sub: 'abc' }, process.env.JWT_SECRET) } };
  const res = crearRespuesta();
  await verificarToken(req, res, assert.fail);
  assert.equal(res.statusCode, 401);
  assert.equal(res.cuerpo.error.codigo, 'NO_AUTENTICADO');
});

test('una cuenta inactiva responde 403 y los fallos de base pasan al manejador global', async () => {
  const inactiva = await verificar(42, async () => ({
    rows: [{ id: 42, activo: false, rol: 'empleado', permisos: [] }],
  }));
  assert.equal(inactiva.res.statusCode, 403);
  assert.equal(inactiva.res.cuerpo.error.codigo, 'CUENTA_INACTIVA');

  const dbError = new Error('fallo de base');
  const fallo = await verificar(42, async () => {
    throw dbError;
  });
  assert.equal(fallo.errorSiguiente, dbError);
  assert.equal(fallo.res.statusCode, null);
});

test('requierePermiso concede el acceso autorizado y rechaza el resto', () => {
  const empleado = { usuario: { permisos: obtenerPermisos('empleado') } };
  const admin = { usuario: { permisos: obtenerPermisos('administrador') } };
  const sinPermiso = crearRespuesta();
  let siguiente = false;

  requierePermiso('productos:ver')(empleado, crearRespuesta(), () => { siguiente = true; });
  assert.equal(siguiente, true);

  requierePermiso('productos:eliminar')(empleado, sinPermiso, assert.fail);
  assert.equal(sinPermiso.statusCode, 403);
  assert.equal(sinPermiso.cuerpo.error.codigo, 'SIN_PERMISO');

  let adminPermitido = false;
  requierePermiso('productos:eliminar')(admin, crearRespuesta(), () => { adminPermitido = true; });
  assert.equal(adminPermitido, true);
});

test('login devuelve permisos actuales y comprueba la cuenta activa después de la clave', async () => {
  const passwordHash = await bcrypt.hash('ClaveCorrecta123', 4);
  let fila = {
    id: 42,
    nombre: 'Ana',
    email: 'ana@ejemplo.com',
    password_hash: passwordHash,
    rol: 'empleado',
    solicitudAdmin: null,
    activo: true,
    creadoEn: '2026-11-06T15:30:00.000Z',
  };

  await conConsulta(async () => ({ rows: [fila] }), async () => {
    const resultado = await loginUsuario({ email: fila.email, password: 'ClaveCorrecta123' });
    assert.equal(resultado.usuario.rol, 'empleado');
    assert.ok(resultado.usuario.permisos.includes('productos:ver'));
    assert.ok(!('password_hash' in resultado.usuario));
    assert.equal(jwt.verify(resultado.token, process.env.JWT_SECRET).sub, '42');

    fila = { ...fila, activo: false };
    await assert.rejects(
      loginUsuario({ email: fila.email, password: 'ClaveCorrecta123' }),
      (error) => error.codigo === 'CUENTA_INACTIVA'
    );
    await assert.rejects(
      loginUsuario({ email: fila.email, password: 'ClaveIncorrecta' }),
      (error) => error.codigo === 'CREDENCIALES_INVALIDAS'
    );
  });
});

test('un empleado no puede cambiar el precio durante una actualización concurrente', async () => {
  // T39: actualizarProducto bloquea la fila (SELECT ... FOR UPDATE) dentro de una
  // transacción y compara con el precio guardado, así que otra edición simultánea
  // no puede colarse entre la comparación y el UPDATE.
  const llamadas = [];
  const cliente = {
    query: async (sql, valores) => {
      llamadas.push({ sql, valores });
      if (/FOR UPDATE/.test(sql)) {
        return { rows: [{ precio: '2000.00', tarifa_iva: 19, proveedor_id: null, activo: true, imagen_url: null }] };
      }
      return { rows: [] };
    },
    release: () => {},
  };
  const connectOriginal = pool.connect;
  pool.connect = async () => cliente;
  try {
    await assert.rejects(
      actualizarProducto(
        15,
        { nombre: 'Martillo', categoriaId: 1, precio: 1000, stock: 3 },
        { puedeCambiarPrecio: false }
      ),
      (error) => error instanceof ErrorApi && error.status === 403 && error.codigo === 'SIN_PERMISO'
    );
  } finally {
    pool.connect = connectOriginal;
  }

  const sqls = llamadas.map((llamada) => llamada.sql.trim());
  assert.equal(sqls[0], 'BEGIN');
  assert.match(sqls[1], /FROM productos WHERE id = \$1 FOR UPDATE/);
  assert.equal(sqls.at(-1), 'ROLLBACK');
  assert.ok(!sqls.some((sql) => /^UPDATE productos/.test(sql)), 'no debe llegar al UPDATE');
});
