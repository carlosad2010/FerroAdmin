// Pruebas de clientes (T38, CONTRATO_API.md §5.9 y §5.2).
// Las de validación son puras. Las demás llaman a las rutas reales por HTTP con un
// Administrador (el usuario 1) y un Empleado de prueba.
//
// Cómo ejecutarlas, desde backend/:   npm test
// Requisitos: backend/.env con DATABASE_URL y el usuario 1 como administrador.
// Crean clientes cuyo nombre empieza por "T38 prueba" y los borran al terminar.

import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import cookieParser from 'cookie-parser';
import jwt from 'jsonwebtoken';
import { pool } from '../config/db.js';
import clientesRoutes from '../routes/clientes.js';
import { digitoNit, validarPersona } from '../services/validacionPersona.js';

process.env.JWT_SECRET ||= 'secreto-solo-para-pruebas';

const PREFIJO = 'T38 prueba';
const CAMPOS_CLIENTE = [
  'id', 'tipoPersona', 'tipoDocumento', 'numeroDocumento', 'digitoVerificacion', 'nombre',
  'nombres', 'apellidos', 'razonSocial', 'contacto', 'telefono', 'correo', 'direccion',
  'ciudad', 'notas', 'activo', 'creadoEn', 'actualizadoEn',
];

let servidor;
let base;
let cookieAdmin;
let cookieEmpleado;
let empleadoId;
let contador = 0;

// Número de documento que no se repite entre pruebas ni entre ejecuciones.
const documentoUnico = () => `${Date.now()}${++contador}`.slice(-14);

const personaNatural = (extra = {}) => ({
  tipoPersona: 'natural',
  tipoDocumento: 'CC',
  numeroDocumento: documentoUnico(),
  nombres: `${PREFIJO} Luis`,
  apellidos: 'Pérez',
  telefono: '300 123-4567',
  correo: 'Luis@Ejemplo.com',
  ciudad: 'Bogotá',
  ...extra,
});

const empresa = (extra = {}) => {
  const numeroDocumento = documentoUnico();
  return {
    tipoPersona: 'empresa',
    tipoDocumento: 'NIT',
    numeroDocumento,
    digitoVerificacion: digitoNit(numeroDocumento),
    razonSocial: `${PREFIJO} Andina S.A.S.`,
    contacto: 'Marta Ríos',
    ...extra,
  };
};

async function pedir(metodo, ruta, { cuerpo, sesion = 'admin' } = {}) {
  const headers = {};
  if (sesion === 'admin') headers.Cookie = cookieAdmin;
  if (sesion === 'empleado') headers.Cookie = cookieEmpleado;
  if (cuerpo !== undefined) headers['Content-Type'] = 'application/json';
  const r = await fetch(`${base}${ruta}`, {
    method: metodo,
    headers,
    body: cuerpo !== undefined ? JSON.stringify(cuerpo) : undefined,
  });
  const texto = await r.text();
  return { status: r.status, json: texto ? JSON.parse(texto) : null };
}

function esError(r, status, codigo) {
  assert.equal(r.status, status, JSON.stringify(r.json));
  assert.equal(r.json.error.codigo, codigo);
}

const camposConError = (r) => r.json.error.detalles.map((d) => d.campo);

async function crear(cuerpo = personaNatural(), sesion = 'admin') {
  const r = await pedir('POST', '/clientes', { cuerpo, sesion });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  return r.json.data;
}

before(async () => {
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api/clientes', clientesRoutes);
  await new Promise((listo) => {
    servidor = app.listen(0, listo);
  });
  base = `http://localhost:${servidor.address().port}/api`;
  cookieAdmin = `ferro_token=${jwt.sign({ sub: 1 }, process.env.JWT_SECRET, { expiresIn: '5m' })}`;

  const empleado = await pool.query(
    `INSERT INTO usuarios (nombre, email, password_hash, rol, es_empleado, activo)
     VALUES ($1, $2, 'hash-de-prueba', 'empleado', true, true) RETURNING id`,
    [`${PREFIJO} empleado`, `t38.empleado.${Date.now()}@ejemplo.com`]
  );
  empleadoId = empleado.rows[0].id;
  cookieEmpleado = `ferro_token=${jwt.sign({ sub: empleadoId }, process.env.JWT_SECRET, { expiresIn: '5m' })}`;
});

after(async () => {
  await pool.query('DELETE FROM clientes WHERE nombres LIKE $1 OR razon_social LIKE $1', [`${PREFIJO}%`]);
  await pool.query('DELETE FROM usuarios WHERE id = $1', [empleadoId]);
  await new Promise((listo) => servidor.close(listo));
  await pool.end();
});

// ---------- Validación (sin base de datos) ----------

describe('validarPersona', () => {
  test('el dígito de verificación del NIT 900123456 es 8 (ejemplo del contrato)', () => {
    assert.equal(digitoNit('900123456'), '8');
  });

  test('persona natural válida: limpia el teléfono, pasa el correo a minúsculas y deja en null lo que no aplica', () => {
    const { detalles, valores } = validarPersona(personaNatural({ numeroDocumento: '1020304050' }));
    assert.deepEqual(detalles, []);
    assert.equal(valores.telefono, '3001234567');
    assert.equal(valores.correo, 'luis@ejemplo.com');
    assert.equal(valores.razonSocial, null);
    assert.equal(valores.digitoVerificacion, null);
  });

  test('el teléfono acepta un + inicial y rechaza menos de 7 dígitos', () => {
    assert.equal(validarPersona(personaNatural({ telefono: '+57 300-123-4567' })).valores.telefono, '+573001234567');
    assert.deepEqual(validarPersona(personaNatural({ telefono: '12345' })).detalles.map((d) => d.campo), ['telefono']);
  });

  test('una empresa debe usar NIT y el dígito debe corresponder', () => {
    const sinNit = validarPersona(empresa({ tipoDocumento: 'CC' }));
    assert.ok(sinNit.detalles.some((d) => d.campo === 'tipoDocumento'));
    const malDigito = validarPersona(empresa({ numeroDocumento: '900123456', digitoVerificacion: '5' }));
    assert.deepEqual(malDigito.detalles.map((d) => d.campo), ['digitoVerificacion']);
    assert.deepEqual(validarPersona(empresa({ numeroDocumento: '900123456', digitoVerificacion: '8' })).detalles, []);
  });

  test('el pasaporte acepta letras y números; la CC solo dígitos', () => {
    assert.deepEqual(validarPersona(personaNatural({ tipoDocumento: 'PASAPORTE', numeroDocumento: 'AB123456' })).detalles, []);
    assert.deepEqual(
      validarPersona(personaNatural({ tipoDocumento: 'CC', numeroDocumento: 'AB123456' })).detalles.map((d) => d.campo),
      ['numeroDocumento']
    );
  });

  test('el correo es opcional en clientes y obligatorio cuando se pide (proveedores)', () => {
    assert.deepEqual(validarPersona(personaNatural({ correo: undefined })).detalles, []);
    const sinCorreo = validarPersona(personaNatural({ correo: undefined }), { correoObligatorio: true });
    assert.deepEqual(sinCorreo.detalles.map((d) => d.campo), ['correo']);
  });

  test('un cuerpo vacío o que no es un objeto reporta los campos obligatorios', () => {
    for (const cuerpo of [{}, null, 'texto', []]) {
      const campos = validarPersona(cuerpo).detalles.map((d) => d.campo);
      assert.ok(campos.includes('tipoPersona'));
      assert.ok(campos.includes('tipoDocumento'));
      assert.ok(campos.includes('numeroDocumento'));
    }
  });
});

// ---------- Crear ----------

describe('POST /api/clientes', () => {
  test('el administrador crea una persona natural: 201, activo, con la forma del contrato y el nombre calculado', async () => {
    const cuerpo = personaNatural();
    const r = await pedir('POST', '/clientes', { cuerpo });
    assert.equal(r.status, 201);
    assert.deepEqual(Object.keys(r.json.data), CAMPOS_CLIENTE);
    assert.equal(r.json.data.nombre, `${PREFIJO} Luis Pérez`);
    assert.equal(r.json.data.telefono, '3001234567');
    assert.equal(r.json.data.correo, 'luis@ejemplo.com');
    assert.equal(r.json.data.razonSocial, null);
    assert.equal(r.json.data.activo, true);
  });

  test('un empleado también puede crear clientes (clientes:editar)', async () => {
    const cliente = await crear(personaNatural(), 'empleado');
    assert.equal(cliente.activo, true);
  });

  test('crea una empresa con NIT: el nombre es la razón social y los nombres quedan en null', async () => {
    const cuerpo = empresa();
    const cliente = await crear(cuerpo);
    assert.equal(cliente.nombre, cuerpo.razonSocial);
    assert.equal(cliente.digitoVerificacion, cuerpo.digitoVerificacion);
    assert.equal(cliente.nombres, null);
    assert.equal(cliente.apellidos, null);
    assert.equal(cliente.contacto, 'Marta Ríos');
  });

  test('un NIT con dígito de verificación incorrecto: 400', async () => {
    const cuerpo = empresa();
    cuerpo.digitoVerificacion = cuerpo.digitoVerificacion === '0' ? '1' : '0';
    const r = await pedir('POST', '/clientes', { cuerpo });
    esError(r, 400, 'VALIDACION');
    assert.deepEqual(camposConError(r), ['digitoVerificacion']);
  });

  test('un cuerpo vacío: 400 con los campos que faltan', async () => {
    const r = await pedir('POST', '/clientes', { cuerpo: {} });
    esError(r, 400, 'VALIDACION');
    assert.ok(camposConError(r).includes('tipoPersona'));
  });

  test('el mismo tipo y número de documento otra vez: 409 CONFLICTO', async () => {
    const cuerpo = personaNatural();
    await crear(cuerpo);
    esError(await pedir('POST', '/clientes', { cuerpo }), 409, 'CONFLICTO');
  });

  test('el mismo número con otro tipo de documento sí se permite', async () => {
    const numeroDocumento = documentoUnico();
    await crear(personaNatural({ numeroDocumento }));
    await crear(personaNatural({ numeroDocumento, tipoDocumento: 'CE' }));
  });

  test('sin sesión: 401', async () => {
    esError(await pedir('POST', '/clientes', { cuerpo: personaNatural(), sesion: 'ninguna' }), 401, 'NO_AUTENTICADO');
  });
});

// ---------- Consultar ----------

describe('GET /api/clientes', () => {
  test('busca por parte del nombre (sin distinguir mayúsculas) y por número de documento', async () => {
    const cuerpo = personaNatural({ nombres: `${PREFIJO} Zacarías` });
    const cliente = await crear(cuerpo);

    const porNombre = await pedir('GET', '/clientes?buscar=t38 prueba zacarías');
    assert.equal(porNombre.status, 200);
    assert.deepEqual(porNombre.json.data.map((c) => c.id), [cliente.id]);

    const porDocumento = await pedir('GET', `/clientes?buscar=${cuerpo.numeroDocumento}`);
    assert.deepEqual(porDocumento.json.data.map((c) => c.id), [cliente.id]);
  });

  test('busca una empresa por su razón social', async () => {
    const cliente = await crear(empresa({ razonSocial: `${PREFIJO} Ferretería Norte` }));
    const r = await pedir('GET', '/clientes?buscar=ferretería norte');
    assert.deepEqual(r.json.data.map((c) => c.id), [cliente.id]);
  });

  test('un % o _ en la búsqueda no actúa como comodín', async () => {
    await crear(personaNatural());
    const r = await pedir('GET', '/clientes?buscar=%25');
    assert.equal(r.status, 200);
    assert.deepEqual(r.json.data, []);
  });

  test('filtra por tipoPersona y por activo', async () => {
    const natural = await crear(personaNatural({ nombres: `${PREFIJO} Filtro` }));
    const juridica = await crear(empresa({ razonSocial: `${PREFIJO} Filtro SAS` }));
    await pedir('PATCH', `/clientes/${juridica.id}/estado`, { cuerpo: { activo: false } });

    const empresas = await pedir('GET', '/clientes?buscar=T38 prueba filtro&tipoPersona=empresa');
    assert.deepEqual(empresas.json.data.map((c) => c.id), [juridica.id]);

    const activos = await pedir('GET', '/clientes?buscar=T38 prueba filtro&activo=true');
    assert.deepEqual(activos.json.data.map((c) => c.id), [natural.id]);

    const inactivos = await pedir('GET', '/clientes?buscar=T38 prueba filtro&activo=false');
    assert.deepEqual(inactivos.json.data.map((c) => c.id), [juridica.id]);
  });

  test('pagina: limite y pagina cambian los datos y el meta', async () => {
    for (let i = 0; i < 3; i += 1) await crear(personaNatural({ nombres: `${PREFIJO} Pagina` }));
    const r1 = await pedir('GET', '/clientes?buscar=T38 prueba pagina&limite=2&pagina=1');
    const r2 = await pedir('GET', '/clientes?buscar=T38 prueba pagina&limite=2&pagina=2');
    assert.equal(r1.json.data.length, 2);
    assert.equal(r2.json.data.length, 1);
    assert.deepEqual(r1.json.meta, { total: 3, pagina: 1, limite: 2, totalPaginas: 2 });
  });

  test('parámetros inválidos: 400', async () => {
    for (const consulta of ['tipoPersona=otro', 'activo=quizas', 'pagina=0', 'limite=101']) {
      esError(await pedir('GET', `/clientes?${consulta}`), 400, 'VALIDACION');
    }
  });

  test('sin sesión: 401', async () => {
    esError(await pedir('GET', '/clientes', { sesion: 'ninguna' }), 401, 'NO_AUTENTICADO');
  });
});

describe('GET /api/clientes/:id', () => {
  test('devuelve el cliente', async () => {
    const cliente = await crear();
    const r = await pedir('GET', `/clientes/${cliente.id}`);
    assert.equal(r.status, 200);
    assert.equal(r.json.data.id, cliente.id);
  });

  test('id que no existe: 404; id que no es un entero: 400', async () => {
    esError(await pedir('GET', '/clientes/2147483647'), 404, 'NO_ENCONTRADO');
    esError(await pedir('GET', '/clientes/abc'), 400, 'VALIDACION');
  });
});

// ---------- Editar ----------

describe('PUT /api/clientes/:id', () => {
  test('reemplaza los campos y refresca actualizadoEn', async () => {
    const cliente = await crear();
    const r = await pedir('PUT', `/clientes/${cliente.id}`, {
      cuerpo: personaNatural({ numeroDocumento: cliente.numeroDocumento, ciudad: 'Medellín', telefono: undefined }),
      sesion: 'empleado',
    });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.equal(r.json.data.ciudad, 'Medellín');
    assert.equal(r.json.data.telefono, null);
    assert.ok(new Date(r.json.data.actualizadoEn) >= new Date(cliente.actualizadoEn));
  });

  test('puede dejar su propio documento sin que cuente como repetido', async () => {
    const cliente = await crear();
    const r = await pedir('PUT', `/clientes/${cliente.id}`, {
      cuerpo: personaNatural({ numeroDocumento: cliente.numeroDocumento }),
    });
    assert.equal(r.status, 200);
  });

  test('quedarse con el documento de otro cliente: 409', async () => {
    const a = await crear();
    const b = await crear();
    const r = await pedir('PUT', `/clientes/${b.id}`, { cuerpo: personaNatural({ numeroDocumento: a.numeroDocumento }) });
    esError(r, 409, 'CONFLICTO');
  });

  test('cliente que no existe: 404; datos inválidos: 400', async () => {
    esError(await pedir('PUT', '/clientes/2147483647', { cuerpo: personaNatural() }), 404, 'NO_ENCONTRADO');
    const cliente = await crear();
    esError(await pedir('PUT', `/clientes/${cliente.id}`, { cuerpo: { tipoPersona: 'natural' } }), 400, 'VALIDACION');
  });
});

// ---------- Activar e inactivar ----------

describe('PATCH /api/clientes/:id/estado', () => {
  test('el administrador inactiva y vuelve a activar; el cliente no se borra', async () => {
    const cliente = await crear();
    const apagado = await pedir('PATCH', `/clientes/${cliente.id}/estado`, { cuerpo: { activo: false } });
    assert.equal(apagado.status, 200);
    assert.equal(apagado.json.data.activo, false);
    const encendido = await pedir('PATCH', `/clientes/${cliente.id}/estado`, { cuerpo: { activo: true } });
    assert.equal(encendido.json.data.activo, true);
  });

  test('un empleado no puede inactivar (clientes:inactivar es solo del administrador): 403', async () => {
    const cliente = await crear();
    const r = await pedir('PATCH', `/clientes/${cliente.id}/estado`, { cuerpo: { activo: false }, sesion: 'empleado' });
    esError(r, 403, 'SIN_PERMISO');
    assert.equal((await pedir('GET', `/clientes/${cliente.id}`)).json.data.activo, true);
  });

  test('activo que no es booleano: 400; cliente que no existe: 404', async () => {
    const cliente = await crear();
    esError(await pedir('PATCH', `/clientes/${cliente.id}/estado`, { cuerpo: { activo: 'no' } }), 400, 'VALIDACION');
    esError(await pedir('PATCH', '/clientes/2147483647/estado', { cuerpo: { activo: false } }), 404, 'NO_ENCONTRADO');
  });
});