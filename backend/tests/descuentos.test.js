// Pruebas de descuentos y del tope máximo (T41, CONTRATO_API.md §5.8).
// Llaman a las rutas reales por HTTP con un Administrador (el usuario 1 del seed)
// y un Empleado de prueba.
//
// Cómo ejecutarlas, desde backend/:   npm test
// Requisitos: backend/.env con DATABASE_URL y la base cargada con sql/setup.sql y sql/seed.sql.
// Crean descuentos cuyo nombre empieza por "T41 prueba" y los borran al terminar.
// Cambian el tope durante algunas pruebas y lo dejan como estaba.

import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import cookieParser from 'cookie-parser';
import jwt from 'jsonwebtoken';
import { pool } from '../config/db.js';
import descuentosRoutes from '../routes/descuentos.js';
import parametrosRoutes from '../routes/parametros.js';

process.env.JWT_SECRET ||= 'secreto-solo-para-pruebas';

const PREFIJO = 'T41 prueba';
const CAMPOS_DESCUENTO = [
  'id', 'nombre', 'porcentaje', 'alcance', 'categoria', 'producto', 'vigenteDesde',
  'vigenteHasta', 'activo', 'creadoPor', 'creadoEn', 'actualizadoEn',
];

let servidor;
let base;
let cookieAdmin;
let cookieEmpleado;
let empleadoId;
let topeOriginal;
let producto; // { id, categoriaId } de un producto del seed
let otraCategoriaId;
let contador = 0;

const nombreUnico = (texto = 'descuento') => `${PREFIJO} ${texto} ${Date.now()}-${++contador}`;

// Fecha AAAA-MM-DD a `dias` de hoy, en hora de Colombia (igual que el servidor).
const diaColombia = (dias = 0) => {
  const fecha = new Date(Date.now() + dias * 864e5);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(fecha);
};

async function pedir(metodo, ruta, { cuerpo, sesion = 'admin' } = {}) {
  const headers = { Cookie: sesion === 'admin' ? cookieAdmin : cookieEmpleado };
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

async function crear(extra = {}) {
  const r = await pedir('POST', '/descuentos', {
    cuerpo: { nombre: nombreUnico(), porcentaje: 5, alcance: 'venta', ...extra },
  });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  return r.json.data;
}

const cambiarTope = (porcentaje) =>
  pool.query(
    `INSERT INTO parametros (clave, valor) VALUES ('descuento_maximo_pct', $1)
     ON CONFLICT (clave) DO UPDATE SET valor = EXCLUDED.valor`,
    [String(porcentaje)]
  );

before(async () => {
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api/descuentos', descuentosRoutes);
  app.use('/api/parametros', parametrosRoutes);
  await new Promise((listo) => {
    servidor = app.listen(0, listo);
  });
  base = `http://localhost:${servidor.address().port}/api`;
  cookieAdmin = `ferro_token=${jwt.sign({ sub: 1 }, process.env.JWT_SECRET, { expiresIn: '5m' })}`;

  const empleado = await pool.query(
    `INSERT INTO usuarios (nombre, email, password_hash, rol, es_empleado, activo)
     VALUES ($1, $2, 'hash-de-prueba', 'empleado', true, true) RETURNING id`,
    [`${PREFIJO} empleado`, `t41.empleado.${Date.now()}@ejemplo.com`]
  );
  empleadoId = empleado.rows[0].id;
  cookieEmpleado = `ferro_token=${jwt.sign({ sub: empleadoId }, process.env.JWT_SECRET, { expiresIn: '5m' })}`;

  const tope = await pool.query("SELECT valor FROM parametros WHERE clave = 'descuento_maximo_pct'");
  topeOriginal = tope.rows[0]?.valor ?? null;
  await cambiarTope(10);

  const fila = await pool.query('SELECT id, categoria_id FROM productos WHERE categoria_id IS NOT NULL ORDER BY id LIMIT 1');
  assert.equal(fila.rows.length, 1, 'No hay productos: ejecuta sql/seed.sql');
  producto = { id: fila.rows[0].id, categoriaId: fila.rows[0].categoria_id };
  const otra = await pool.query('SELECT id FROM categorias WHERE id <> $1 ORDER BY id LIMIT 1', [producto.categoriaId]);
  otraCategoriaId = otra.rows[0].id;
});

after(async () => {
  await pool.query('DELETE FROM descuentos WHERE nombre LIKE $1', [`${PREFIJO}%`]);
  if (topeOriginal === null) await pool.query("DELETE FROM parametros WHERE clave = 'descuento_maximo_pct'");
  else await cambiarTope(topeOriginal);
  await pool.query('DELETE FROM usuarios WHERE id = $1', [empleadoId]);
  await new Promise((listo) => servidor.close(listo));
  await pool.end();
});

// ---------- Crear ----------

describe('POST /api/descuentos', () => {
  test('el administrador crea un descuento: 201, activo y con la forma del contrato', async () => {
    const nombre = nombreUnico('promo');
    const r = await pedir('POST', '/descuentos', {
      cuerpo: { nombre, porcentaje: 7.5, alcance: 'producto', productoId: producto.id, vigenteDesde: diaColombia(0), vigenteHasta: null },
    });
    assert.equal(r.status, 201);
    assert.deepEqual(Object.keys(r.json.data), CAMPOS_DESCUENTO);
    assert.equal(r.json.data.nombre, nombre);
    assert.equal(r.json.data.porcentaje, 7.5);
    assert.equal(r.json.data.producto.id, producto.id);
    assert.equal(r.json.data.categoria, null);
    assert.equal(r.json.data.activo, true);
    assert.equal(r.json.data.vigenteDesde, diaColombia(0));
    assert.equal(r.json.data.creadoPor.id, 1);
  });

  test('un empleado no puede crear descuentos (403)', async () => {
    const r = await pedir('POST', '/descuentos', {
      sesion: 'empleado',
      cuerpo: { nombre: nombreUnico(), porcentaje: 5, alcance: 'venta' },
    });
    esError(r, 403, 'SIN_PERMISO');
  });

  test('un porcentaje por encima del tope responde 400 en porcentaje', async () => {
    const r = await pedir('POST', '/descuentos', { cuerpo: { nombre: nombreUnico(), porcentaje: 10.01, alcance: 'venta' } });
    esError(r, 400, 'VALIDACION');
    assert.deepEqual(camposConError(r), ['porcentaje']);
  });

  test('el alcance exige su referencia: categoria → categoriaId, producto → productoId', async () => {
    const sinCategoria = await pedir('POST', '/descuentos', { cuerpo: { nombre: nombreUnico(), porcentaje: 5, alcance: 'categoria' } });
    assert.deepEqual(camposConError(sinCategoria), ['categoriaId']);
    const sinProducto = await pedir('POST', '/descuentos', { cuerpo: { nombre: nombreUnico(), porcentaje: 5, alcance: 'producto' } });
    assert.deepEqual(camposConError(sinProducto), ['productoId']);
  });

  test('con alcance venta, categoriaId y productoId se ignoran', async () => {
    const creado = await crear({ alcance: 'venta', productoId: producto.id, categoriaId: producto.categoriaId });
    assert.equal(creado.producto, null);
    assert.equal(creado.categoria, null);
  });

  test('un producto o una categoría que no existen responden 400', async () => {
    const r = await pedir('POST', '/descuentos', { cuerpo: { nombre: nombreUnico(), porcentaje: 5, alcance: 'producto', productoId: 2147483647 } });
    esError(r, 400, 'VALIDACION');
    assert.deepEqual(camposConError(r), ['productoId']);
  });

  const invalidos = [
    ['nombre de 1 carácter', { nombre: 'x' }, ['nombre']],
    ['porcentaje 0', { porcentaje: 0 }, ['porcentaje']],
    ['porcentaje con 3 decimales', { porcentaje: 1.234 }, ['porcentaje']],
    ['porcentaje como texto', { porcentaje: '5' }, ['porcentaje']],
    ['alcance desconocido', { alcance: 'cliente' }, ['alcance']],
    ['fecha que no existe', { vigenteDesde: '2026-02-30' }, ['vigenteDesde']],
    ['fechas al revés', { vigenteDesde: '2026-12-10', vigenteHasta: '2026-12-01' }, ['vigenteHasta']],
  ];
  for (const [caso, cambio, campos] of invalidos) {
    test(`${caso} responde 400`, async () => {
      const r = await pedir('POST', '/descuentos', { cuerpo: { nombre: nombreUnico(), porcentaje: 5, alcance: 'venta', ...cambio } });
      esError(r, 400, 'VALIDACION');
      assert.deepEqual(camposConError(r), campos);
    });
  }

  test('un nombre repetido responde 409', async () => {
    const creado = await crear();
    const r = await pedir('POST', '/descuentos', { cuerpo: { nombre: creado.nombre, porcentaje: 5, alcance: 'venta' } });
    esError(r, 409, 'CONFLICTO');
  });
});

// ---------- Listar ----------

describe('GET /api/descuentos', () => {
  test('el administrador ve todos, también los inactivos y los vencidos', async () => {
    const marca = nombreUnico('lista');
    const inactivo = await crear({ nombre: `${marca} inactivo` });
    await pedir('PATCH', `/descuentos/${inactivo.id}/estado`, { cuerpo: { activo: false } });
    await crear({ nombre: `${marca} vencido`, vigenteHasta: diaColombia(-1) });
    await crear({ nombre: `${marca} vigente` });

    const r = await pedir('GET', `/descuentos?buscar=${encodeURIComponent(marca)}`);
    assert.equal(r.status, 200);
    assert.equal(r.json.meta.total, 3);

    const soloActivos = await pedir('GET', `/descuentos?buscar=${encodeURIComponent(marca)}&activo=true&soloVigentes=true`);
    assert.deepEqual(soloActivos.json.data.map((d) => d.nombre), [`${marca} vigente`]);
  });

  test('el empleado solo recibe los activos, vigentes y dentro del tope, aunque pida otra cosa', async () => {
    const marca = nombreUnico('pos');
    const inactivo = await crear({ nombre: `${marca} A inactivo` });
    await pedir('PATCH', `/descuentos/${inactivo.id}/estado`, { cuerpo: { activo: false } });
    await crear({ nombre: `${marca} B vencido`, vigenteHasta: diaColombia(-1) });
    await crear({ nombre: `${marca} C futuro`, vigenteDesde: diaColombia(2) });
    await crear({ nombre: `${marca} D de 10`, porcentaje: 10 });
    await crear({ nombre: `${marca} E de 4`, porcentaje: 4, vigenteDesde: diaColombia(0), vigenteHasta: diaColombia(0) });

    const filtro = `/descuentos?buscar=${encodeURIComponent(marca)}&activo=false`;
    const r = await pedir('GET', filtro, { sesion: 'empleado' });
    assert.equal(r.status, 200);
    assert.deepEqual(r.json.data.map((d) => d.nombre), [`${marca} D de 10`, `${marca} E de 4`]);

    // Al bajar el tope a 5, el de 10 deja de salir para el POS (pero sigue existiendo).
    await cambiarTope(5);
    try {
      const conTopeBajo = await pedir('GET', filtro, { sesion: 'empleado' });
      assert.deepEqual(conTopeBajo.json.data.map((d) => d.nombre), [`${marca} E de 4`]);
    } finally {
      await cambiarTope(10);
    }
  });

  test('con productoId trae los del producto, los de su categoría y los de toda la venta', async () => {
    const marca = nombreUnico('aplica');
    await crear({ nombre: `${marca} 1 producto`, alcance: 'producto', productoId: producto.id });
    await crear({ nombre: `${marca} 2 categoria`, alcance: 'categoria', categoriaId: producto.categoriaId });
    await crear({ nombre: `${marca} 3 venta`, alcance: 'venta' });
    await crear({ nombre: `${marca} 4 otra categoria`, alcance: 'categoria', categoriaId: otraCategoriaId });

    const r = await pedir('GET', `/descuentos?buscar=${encodeURIComponent(marca)}&productoId=${producto.id}`);
    assert.deepEqual(r.json.data.map((d) => d.nombre), [`${marca} 1 producto`, `${marca} 2 categoria`, `${marca} 3 venta`]);
  });

  test('parámetros inválidos responden 400', async () => {
    const r = await pedir('GET', '/descuentos?alcance=x&activo=si&limite=0');
    esError(r, 400, 'VALIDACION');
    assert.deepEqual(camposConError(r), ['alcance', 'activo', 'limite']);
  });
});

// ---------- Detalle, editar y estado ----------

describe('GET, PUT y PATCH /api/descuentos/:id', () => {
  test('detalle: 200 para el administrador, 403 para el empleado, 404 si no existe', async () => {
    const creado = await crear();
    assert.equal((await pedir('GET', `/descuentos/${creado.id}`)).json.data.id, creado.id);
    esError(await pedir('GET', `/descuentos/${creado.id}`, { sesion: 'empleado' }), 403, 'SIN_PERMISO');
    esError(await pedir('GET', '/descuentos/2147483647'), 404, 'NO_ENCONTRADO');
    esError(await pedir('GET', '/descuentos/abc'), 400, 'VALIDACION');
  });

  test('PUT reemplaza los campos y renueva actualizadoEn', async () => {
    const creado = await crear();
    const r = await pedir('PUT', `/descuentos/${creado.id}`, {
      cuerpo: { nombre: creado.nombre, porcentaje: 8, alcance: 'categoria', categoriaId: producto.categoriaId, vigenteHasta: diaColombia(30) },
    });
    assert.equal(r.status, 200);
    assert.equal(r.json.data.porcentaje, 8);
    assert.equal(r.json.data.alcance, 'categoria');
    assert.equal(r.json.data.categoria.id, producto.categoriaId);
    assert.equal(r.json.data.vigenteHasta, diaColombia(30));
    assert.ok(r.json.data.actualizadoEn >= creado.actualizadoEn);
  });

  test('PUT por encima del tope responde 400; sobre un id que no existe, 404', async () => {
    const creado = await crear();
    esError(await pedir('PUT', `/descuentos/${creado.id}`, { cuerpo: { nombre: creado.nombre, porcentaje: 50, alcance: 'venta' } }), 400, 'VALIDACION');
    esError(await pedir('PUT', '/descuentos/2147483647', { cuerpo: { nombre: nombreUnico(), porcentaje: 5, alcance: 'venta' } }), 404, 'NO_ENCONTRADO');
  });

  test('PATCH estado inactiva y reactiva; activo que no es booleano responde 400', async () => {
    const creado = await crear();
    assert.equal((await pedir('PATCH', `/descuentos/${creado.id}/estado`, { cuerpo: { activo: false } })).json.data.activo, false);
    assert.equal((await pedir('PATCH', `/descuentos/${creado.id}/estado`, { cuerpo: { activo: true } })).json.data.activo, true);
    const r = await pedir('PATCH', `/descuentos/${creado.id}/estado`, { cuerpo: { activo: 'no' } });
    esError(r, 400, 'VALIDACION');
    assert.deepEqual(camposConError(r), ['activo']);
    esError(await pedir('PATCH', `/descuentos/${creado.id}/estado`, { sesion: 'empleado', cuerpo: { activo: false } }), 403, 'SIN_PERMISO');
  });
});

// ---------- Tope ----------

describe('/api/parametros/descuento-maximo', () => {
  test('el empleado puede ver el tope pero no cambiarlo', async () => {
    const r = await pedir('GET', '/parametros/descuento-maximo', { sesion: 'empleado' });
    assert.deepEqual(r.json, { data: { porcentaje: 10 } });
    esError(await pedir('PUT', '/parametros/descuento-maximo', { sesion: 'empleado', cuerpo: { porcentaje: 20 } }), 403, 'SIN_PERMISO');
  });

  test('el administrador cambia el tope; fuera de 0 a 100 responde 400', async () => {
    try {
      const r = await pedir('PUT', '/parametros/descuento-maximo', { cuerpo: { porcentaje: 15 } });
      assert.deepEqual(r.json, { data: { porcentaje: 15 } });
      assert.deepEqual((await pedir('GET', '/parametros/descuento-maximo')).json, { data: { porcentaje: 15 } });

      for (const porcentaje of [-1, 101, '15', 12.345]) {
        const malo = await pedir('PUT', '/parametros/descuento-maximo', { cuerpo: { porcentaje } });
        esError(malo, 400, 'VALIDACION');
        assert.deepEqual(camposConError(malo), ['porcentaje']);
      }
    } finally {
      await cambiarTope(10);
    }
  });

  test('bajar el tope no modifica los descuentos ya creados', async () => {
    const creado = await crear({ porcentaje: 9 });
    try {
      await pedir('PUT', '/parametros/descuento-maximo', { cuerpo: { porcentaje: 3 } });
      assert.equal((await pedir('GET', `/descuentos/${creado.id}`)).json.data.porcentaje, 9);
    } finally {
      await cambiarTope(10);
    }
  });
});
