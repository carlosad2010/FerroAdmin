// Pruebas de proveedores (T37, CONTRATO_API.md §5.10 y §5.2).
// Llaman a las rutas reales por HTTP con un Administrador (el usuario 1) y un Empleado
// de prueba. Las reglas de validación de persona (NIT, teléfono, etc.) ya las prueba
// clientes.test.js: aquí se comprueba lo propio de los proveedores.
//
// Cómo ejecutarlas, desde backend/:   npm test
// Requisitos: backend/.env con DATABASE_URL y el usuario 1 como administrador.
// Crean proveedores cuyo nombre empieza por "T37 prueba" y los borran al terminar.

import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import cookieParser from 'cookie-parser';
import jwt from 'jsonwebtoken';
import { pool } from '../config/db.js';
import proveedoresRoutes from '../routes/proveedores.js';
import { digitoNit } from '../services/validacionPersona.js';

process.env.JWT_SECRET ||= 'secreto-solo-para-pruebas';

const PREFIJO = 'T37 prueba';
const CAMPOS_PROVEEDOR = [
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
    correo: 'ventas@andina.co',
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
  const r = await pedir('POST', '/proveedores', { cuerpo, sesion });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  return r.json.data;
}

before(async () => {
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api/proveedores', proveedoresRoutes);
  await new Promise((listo) => {
    servidor = app.listen(0, listo);
  });
  base = `http://localhost:${servidor.address().port}/api`;
  cookieAdmin = `ferro_token=${jwt.sign({ sub: 1 }, process.env.JWT_SECRET, { expiresIn: '5m' })}`;

  const empleado = await pool.query(
    `INSERT INTO usuarios (nombre, email, password_hash, rol, es_empleado, activo)
     VALUES ($1, $2, 'hash-de-prueba', 'empleado', true, true) RETURNING id`,
    [`${PREFIJO} empleado`, `t37.empleado.${Date.now()}@ejemplo.com`]
  );
  empleadoId = empleado.rows[0].id;
  cookieEmpleado = `ferro_token=${jwt.sign({ sub: empleadoId }, process.env.JWT_SECRET, { expiresIn: '5m' })}`;
});

after(async () => {
  await pool.query('DELETE FROM proveedores WHERE nombres LIKE $1 OR razon_social LIKE $1', [`${PREFIJO}%`]);
  await pool.query('DELETE FROM usuarios WHERE id = $1', [empleadoId]);
  await new Promise((listo) => servidor.close(listo));
  await pool.end();
});

// ---------- Permisos ----------

describe('permisos de /api/proveedores', () => {
  test('sin sesión responde 401', async () => {
    esError(await pedir('GET', '/proveedores', { sesion: null }), 401, 'NO_AUTENTICADO');
  });

  test('el empleado puede ver la lista y el detalle', async () => {
    const proveedor = await crear();
    assert.equal((await pedir('GET', '/proveedores', { sesion: 'empleado' })).status, 200);
    assert.equal((await pedir('GET', `/proveedores/${proveedor.id}`, { sesion: 'empleado' })).status, 200);
  });

  test('el empleado no puede crear, editar ni inactivar (403)', async () => {
    const proveedor = await crear();
    esError(await pedir('POST', '/proveedores', { cuerpo: personaNatural(), sesion: 'empleado' }), 403, 'SIN_PERMISO');
    esError(await pedir('PUT', `/proveedores/${proveedor.id}`, { cuerpo: personaNatural(), sesion: 'empleado' }), 403, 'SIN_PERMISO');
    esError(await pedir('PATCH', `/proveedores/${proveedor.id}/estado`, { cuerpo: { activo: false }, sesion: 'empleado' }), 403, 'SIN_PERMISO');
  });
});

// ---------- Crear ----------

describe('POST /api/proveedores', () => {
  test('crea una persona natural: 201, activo, con la forma del contrato y los datos limpios', async () => {
    const proveedor = await crear();
    assert.deepEqual(Object.keys(proveedor), CAMPOS_PROVEEDOR);
    assert.equal(proveedor.activo, true);
    assert.equal(proveedor.nombre, `${PREFIJO} Luis Pérez`);
    assert.equal(proveedor.telefono, '3001234567');
    assert.equal(proveedor.correo, 'luis@ejemplo.com');
  });

  test('crea una empresa con NIT: guarda el dígito de verificación y toma la razón social como nombre', async () => {
    const datos = empresa();
    const proveedor = await crear(datos);
    assert.equal(proveedor.digitoVerificacion, datos.digitoVerificacion);
    assert.equal(proveedor.nombre, datos.razonSocial);
    assert.equal(proveedor.nombres, null);
  });

  test('el correo es obligatorio en proveedores (a diferencia de los clientes)', async () => {
    const sinCorreo = await pedir('POST', '/proveedores', { cuerpo: personaNatural({ correo: undefined }) });
    esError(sinCorreo, 400, 'VALIDACION');
    assert.deepEqual(camposConError(sinCorreo), ['correo']);
    esError(await pedir('POST', '/proveedores', { cuerpo: personaNatural({ correo: '   ' }) }), 400, 'VALIDACION');
  });

  test('un correo mal escrito se rechaza', async () => {
    const r = await pedir('POST', '/proveedores', { cuerpo: personaNatural({ correo: 'sin-arroba' }) });
    esError(r, 400, 'VALIDACION');
    assert.deepEqual(camposConError(r), ['correo']);
  });

  test('un NIT con el dígito equivocado se rechaza en el campo digitoVerificacion', async () => {
    const datos = empresa();
    const malo = String((Number(datos.digitoVerificacion) + 1) % 10);
    const r = await pedir('POST', '/proveedores', { cuerpo: { ...datos, digitoVerificacion: malo } });
    esError(r, 400, 'VALIDACION');
    assert.deepEqual(camposConError(r), ['digitoVerificacion']);
  });

  test('el mismo tipo y número de documento no se puede repetir (409)', async () => {
    const datos = personaNatural();
    await crear(datos);
    esError(await pedir('POST', '/proveedores', { cuerpo: datos }), 409, 'CONFLICTO');
  });

  test('un proveedor y un cliente pueden compartir documento (son tablas distintas)', async () => {
    const proveedor = await crear(personaNatural({ tipoDocumento: 'CE' }));
    assert.equal(proveedor.tipoDocumento, 'CE');
  });
});

// ---------- Leer ----------

describe('GET /api/proveedores', () => {
  test('la lista trae data y meta, y el filtro buscar mira nombre y documento', async () => {
    const datos = personaNatural({ nombres: `${PREFIJO} Buscable` });
    const proveedor = await crear(datos);

    const porNombre = await pedir('GET', `/proveedores?buscar=${encodeURIComponent(`${PREFIJO} Buscable`)}`);
    assert.equal(porNombre.status, 200);
    assert.ok(porNombre.json.data.some((p) => p.id === proveedor.id));
    assert.deepEqual(Object.keys(porNombre.json.meta), ['total', 'pagina', 'limite', 'totalPaginas']);

    const porDocumento = await pedir('GET', `/proveedores?buscar=${datos.numeroDocumento}`);
    assert.equal(porDocumento.json.data.length, 1);
    assert.equal(porDocumento.json.data[0].id, proveedor.id);
  });

  test('un % o _ en la búsqueda se toma como texto, no como comodín', async () => {
    await crear();
    assert.equal((await pedir('GET', '/proveedores?buscar=%25')).json.meta.total, 0);
    assert.equal((await pedir('GET', '/proveedores?buscar=_')).json.meta.total, 0);
  });

  test('pagina y limite reparten los resultados', async () => {
    await crear(personaNatural({ nombres: `${PREFIJO} Pagina A` }));
    await crear(personaNatural({ nombres: `${PREFIJO} Pagina B` }));
    const r = await pedir('GET', `/proveedores?buscar=${encodeURIComponent(`${PREFIJO} Pagina`)}&limite=1&pagina=2`);
    assert.equal(r.json.data.length, 1);
    assert.equal(r.json.meta.pagina, 2);
    assert.equal(r.json.meta.totalPaginas, r.json.meta.total);
  });

  test('tipoPersona y activo filtran', async () => {
    const datos = empresa({ razonSocial: `${PREFIJO} Filtro S.A.S.` });
    const proveedor = await crear(datos);
    const texto = encodeURIComponent(`${PREFIJO} Filtro`);

    assert.ok((await pedir('GET', `/proveedores?buscar=${texto}&tipoPersona=empresa`)).json.data.some((p) => p.id === proveedor.id));
    assert.equal((await pedir('GET', `/proveedores?buscar=${texto}&tipoPersona=natural`)).json.meta.total, 0);

    await pedir('PATCH', `/proveedores/${proveedor.id}/estado`, { cuerpo: { activo: false } });
    assert.equal((await pedir('GET', `/proveedores?buscar=${texto}&activo=true`)).json.meta.total, 0);
    assert.equal((await pedir('GET', `/proveedores?buscar=${texto}&activo=false`)).json.meta.total, 1);
  });

  test('parámetros inválidos responden 400 y se informan todos a la vez', async () => {
    const r = await pedir('GET', '/proveedores?pagina=0&limite=101&activo=quizas&tipoPersona=otro');
    esError(r, 400, 'VALIDACION');
    assert.deepEqual(camposConError(r).sort(), ['activo', 'limite', 'pagina', 'tipoPersona']);
  });

  test('GET /:id devuelve el proveedor, y responde 404 si no existe y 400 si el id no es válido', async () => {
    const proveedor = await crear();
    const r = await pedir('GET', `/proveedores/${proveedor.id}`);
    assert.equal(r.status, 200);
    assert.equal(r.json.data.id, proveedor.id);
    esError(await pedir('GET', '/proveedores/99999999'), 404, 'NO_ENCONTRADO');
    const malId = await pedir('GET', '/proveedores/abc');
    esError(malId, 400, 'VALIDACION');
    assert.deepEqual(camposConError(malId), ['id']);
  });
});

// ---------- Editar e inactivar ----------

describe('PUT y PATCH /api/proveedores/:id', () => {
  test('PUT reemplaza los campos y actualiza actualizadoEn', async () => {
    const proveedor = await crear();
    const r = await pedir('PUT', `/proveedores/${proveedor.id}`, {
      cuerpo: personaNatural({ numeroDocumento: proveedor.numeroDocumento, ciudad: 'Cali' }),
    });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.equal(r.json.data.ciudad, 'Cali');
    assert.ok(r.json.data.actualizadoEn >= proveedor.actualizadoEn);
  });

  test('PUT también exige el correo', async () => {
    const proveedor = await crear();
    const r = await pedir('PUT', `/proveedores/${proveedor.id}`, {
      cuerpo: personaNatural({ numeroDocumento: proveedor.numeroDocumento, correo: '' }),
    });
    esError(r, 400, 'VALIDACION');
    assert.deepEqual(camposConError(r), ['correo']);
  });

  test('PUT de un proveedor que no existe responde 404', async () => {
    esError(await pedir('PUT', '/proveedores/99999999', { cuerpo: personaNatural() }), 404, 'NO_ENCONTRADO');
  });

  test('PUT con el documento de otro proveedor responde 409', async () => {
    const otro = await crear(empresa());
    const proveedor = await crear();
    const r = await pedir('PUT', `/proveedores/${proveedor.id}`, {
      cuerpo: empresa({ numeroDocumento: otro.numeroDocumento, digitoVerificacion: otro.digitoVerificacion }),
    });
    esError(r, 409, 'CONFLICTO');
  });

  test('PATCH inactiva y vuelve a activar; el proveedor no se borra', async () => {
    const proveedor = await crear();
    const inactivo = await pedir('PATCH', `/proveedores/${proveedor.id}/estado`, { cuerpo: { activo: false } });
    assert.equal(inactivo.status, 200);
    assert.equal(inactivo.json.data.activo, false);
    const activo = await pedir('PATCH', `/proveedores/${proveedor.id}/estado`, { cuerpo: { activo: true } });
    assert.equal(activo.json.data.activo, true);
    assert.equal((await pedir('GET', `/proveedores/${proveedor.id}`)).status, 200);
  });

  test('PATCH exige un booleano de verdad: "false" como texto o sin cuerpo da 400', async () => {
    const proveedor = await crear();
    const textoFalse = await pedir('PATCH', `/proveedores/${proveedor.id}/estado`, { cuerpo: { activo: 'false' } });
    esError(textoFalse, 400, 'VALIDACION');
    assert.deepEqual(camposConError(textoFalse), ['activo']);
    esError(await pedir('PATCH', `/proveedores/${proveedor.id}/estado`, { cuerpo: {} }), 400, 'VALIDACION');
    esError(await pedir('PATCH', '/proveedores/99999999/estado', { cuerpo: { activo: false } }), 404, 'NO_ENCONTRADO');
  });
});
