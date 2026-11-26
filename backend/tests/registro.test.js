import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pool } from '../config/db.js';
import { registrarUsuario as registrarUsuarioController } from '../controllers/auth.js';
import { registrarUsuario } from '../services/auth.js';

// T30: registro con "¿Eres empleado?". No se usa una base real: se reemplaza
// pool.connect por un cliente falso que guarda los usuarios en memoria.

const connectOriginal = pool.connect;

const conConexion = async (cliente, ejecutar) => {
  pool.connect = async () => cliente;
  try {
    return await ejecutar();
  } finally {
    pool.connect = connectOriginal;
  }
};

const crearClienteFalso = (usuariosIniciales = []) => {
  const usuarios = [...usuariosIniciales];
  const consultas = [];
  const cliente = {
    liberado: false,
    async query(sql, valores = []) {
      const consulta = sql.replace(/\s+/g, ' ').trim();
      consultas.push(consulta);

      if (consulta.startsWith('SELECT id FROM usuarios WHERE email')) {
        return { rows: usuarios.filter((u) => u.email === valores[0]).map(({ id }) => ({ id })) };
      }
      if (consulta.startsWith('SELECT COUNT(*)')) {
        return { rows: [{ total: usuarios.length }] };
      }
      if (consulta.startsWith('INSERT INTO usuarios')) {
        const [nombre, email, passwordHash, rol, esEmpleado, solicitudAdmin] = valores;
        const fila = {
          id: usuarios.length + 1, nombre, email, passwordHash, rol, esEmpleado, solicitudAdmin,
          activo: true, creadoEn: new Date('2026-11-26T12:00:00.000Z'),
        };
        usuarios.push(fila);
        return { rows: [fila] };
      }
      return { rows: [] }; // BEGIN, LOCK, COMMIT, ROLLBACK
    },
    release() {
      cliente.liberado = true;
    },
  };
  return { cliente, usuarios, consultas };
};

const datos = (extra = {}) => ({
  nombre: '  Ana Gómez ',
  email: 'Ana@Ejemplo.com',
  password: 'Clave1234',
  esEmpleado: true,
  ...extra,
});

const crearRespuesta = () => ({
  statusCode: null,
  cuerpo: null,
  status(codigo) { this.statusCode = codigo; return this; },
  json(cuerpo) { this.cuerpo = cuerpo; return this; },
});

test('el primer usuario del sistema queda como administrador, diga lo que diga esEmpleado', async () => {
  const falso = crearClienteFalso([]);
  const usuario = await conConexion(falso.cliente, () => registrarUsuario(datos({ esEmpleado: false })));

  assert.equal(usuario.rol, 'administrador');
  assert.equal(usuario.solicitudAdmin, null);
  assert.ok(usuario.permisos.includes('usuarios:gestionar'));
});

test('esEmpleado true crea un empleado sin solicitud', async () => {
  const falso = crearClienteFalso([{ id: 1, email: 'admin@ejemplo.com' }]);
  const usuario = await conConexion(falso.cliente, () => registrarUsuario(datos()));

  assert.equal(usuario.rol, 'empleado');
  assert.equal(usuario.solicitudAdmin, null);
  assert.equal(falso.usuarios[1].esEmpleado, true);
});

test('esEmpleado false crea un empleado con la solicitud de administrador pendiente', async () => {
  const falso = crearClienteFalso([{ id: 1, email: 'admin@ejemplo.com' }]);
  const usuario = await conConexion(falso.cliente, () => registrarUsuario(datos({ esEmpleado: false })));

  assert.equal(usuario.rol, 'empleado');
  assert.equal(usuario.solicitudAdmin, 'pendiente');
  assert.equal(falso.usuarios[1].esEmpleado, false);
  assert.ok(!usuario.permisos.includes('usuarios:gestionar'), 'mientras tanto solo tiene permisos de Empleado');
});

test('guarda el correo en minúsculas, el nombre sin espacios sobrantes y la clave con hash', async () => {
  const falso = crearClienteFalso([{ id: 1, email: 'admin@ejemplo.com' }]);
  await conConexion(falso.cliente, () => registrarUsuario(datos()));

  assert.equal(falso.usuarios[1].email, 'ana@ejemplo.com');
  assert.equal(falso.usuarios[1].nombre, 'Ana Gómez');
  assert.notEqual(falso.usuarios[1].passwordHash, 'Clave1234');
  assert.equal(falso.usuarios[1].passwordHash.length, 60);
});

test('un correo repetido (sin importar mayúsculas) responde CONFLICTO y revierte la transacción', async () => {
  const falso = crearClienteFalso([{ id: 1, email: 'ana@ejemplo.com' }]);

  await assert.rejects(
    conConexion(falso.cliente, () => registrarUsuario(datos())),
    (error) => error.codigo === 'CONFLICTO'
  );
  assert.equal(falso.usuarios.length, 1);
  assert.ok(falso.consultas.includes('ROLLBACK'));
  assert.equal(falso.cliente.liberado, true, 'la conexión se devuelve al pool aunque falle');
});

test('el servidor rechaza datos inválidos con 400 VALIDACION antes de tocar la base', async () => {
  const casos = [
    ['falta esEmpleado', { esEmpleado: undefined }],
    ['esEmpleado como texto', { esEmpleado: 'si' }],
    ['nombre de 1 carácter', { nombre: 'A' }],
    ['nombre de más de 100 caracteres', { nombre: 'A'.repeat(101) }],
    ['correo sin arroba', { email: 'ana.ejemplo.com' }],
    ['clave de 7 caracteres', { password: 'Clave12' }],
    ['clave de más de 72 caracteres', { password: 'C'.repeat(73) }],
  ];

  for (const [descripcion, cambio] of casos) {
    const res = crearRespuesta();
    await registrarUsuarioController({ body: datos(cambio) }, res);
    assert.equal(res.statusCode, 400, descripcion);
    assert.equal(res.cuerpo.error.codigo, 'VALIDACION', descripcion);
  }
});