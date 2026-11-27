// Pruebas de la anulación de ventas (T49, CONTRATO_API.md §5.11 y §6.1): POST /api/ventas/:id/anular.
// Llaman a las rutas reales por HTTP con un Administrador (el usuario 1) y un Empleado de prueba.
// Anular mueve el inventario hacia atrás, así que se comprueba el stock y los movimientos de
// inventario después de cada operación. Las ventas de prueba se registran por la misma API.
//
// Cómo ejecutarlas, desde backend/:   npm test
// Requisitos: backend/.env con DATABASE_URL, el usuario 1 como administrador y una categoría.
// Crean dos productos y un empleado "T49 prueba", registran ventas con ellos y lo borran todo al terminar.

import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import cookieParser from 'cookie-parser';
import jwt from 'jsonwebtoken';
import { pool } from '../config/db.js';
import ventasRoutes from '../routes/ventas.js';

process.env.JWT_SECRET ||= 'secreto-solo-para-pruebas';

const PREFIJO = 'T49 prueba';

let servidor;
let base;
let cookieAdmin;
let cookieEmpleado;
let empleadoId;
let A; // producto con IVA 19 %
let B; // producto con IVA 5 %
let actividadBase;
const ventasCreadas = [];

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

const stockDe = async (id) => (await pool.query('SELECT stock FROM productos WHERE id = $1', [id])).rows[0].stock;
const entradas = async (productoId) =>
  (await pool.query("SELECT cantidad, referencia, motivo FROM movimientos_inventario WHERE producto_id = $1 AND tipo_movimiento = 'ENTRADA' ORDER BY id", [productoId])).rows;

// Una venta real por la API (descuenta el stock). Por defecto: 3 de A y 2 de B.
async function vender(items = [{ productoId: A.id, cantidad: 3 }, { productoId: B.id, cantidad: 2 }]) {
  const r = await pedir('POST', '/ventas', { cuerpo: { items, medioPago: 'efectivo', recibido: 1000000 } });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  ventasCreadas.push(r.json.data.id);
  return r.json.data;
}

const anular = (id, motivo = 'Producto equivocado', sesion = 'admin') =>
  pedir('POST', `/ventas/${id}/anular`, { cuerpo: { motivo }, sesion });

before(async () => {
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api/ventas', ventasRoutes);
  await new Promise((listo) => {
    servidor = app.listen(0, listo);
  });
  base = `http://localhost:${servidor.address().port}/api`;
  cookieAdmin = `ferro_token=${jwt.sign({ sub: 1 }, process.env.JWT_SECRET, { expiresIn: '5m' })}`;

  actividadBase = (await pool.query('SELECT COALESCE(max(id), 0)::int AS m FROM actividad')).rows[0].m;

  const empleado = await pool.query(
    `INSERT INTO usuarios (nombre, email, password_hash, rol, es_empleado, activo)
     VALUES ($1, $2, 'hash-de-prueba', 'empleado', true, true) RETURNING id`,
    [`${PREFIJO} empleado`, `t49.empleado.${Date.now()}@ejemplo.com`]
  );
  empleadoId = empleado.rows[0].id;
  cookieEmpleado = `ferro_token=${jwt.sign({ sub: empleadoId }, process.env.JWT_SECRET, { expiresIn: '5m' })}`;

  const categoria = (await pool.query('SELECT id FROM categorias LIMIT 1')).rows[0].id;
  const producto = async (nombre, stock, tarifaIva) =>
    (await pool.query(
      'INSERT INTO productos (nombre, categoria_id, precio, stock, tarifa_iva) VALUES ($1, $2, 10000, $3, $4) RETURNING id, nombre',
      [`${PREFIJO} ${nombre} ${Date.now()}`, categoria, stock, tarifaIva]
    )).rows[0];
  A = await producto('A', 10, 19);
  B = await producto('B', 4, 5);
});

after(async () => {
  await pool.query('DELETE FROM ventas WHERE id = ANY($1)', [ventasCreadas]);
  await pool.query('DELETE FROM movimientos_inventario WHERE producto_id = ANY($1)', [[A.id, B.id]]);
  await pool.query('DELETE FROM productos WHERE id = ANY($1)', [[A.id, B.id]]);
  await pool.query("DELETE FROM actividad WHERE id > $1 AND tipo LIKE 'venta_%'", [actividadBase]);
  await pool.query('DELETE FROM usuarios WHERE id = $1', [empleadoId]);
  await new Promise((listo) => servidor.close(listo));
  await pool.end();
});

// ---------- Permisos ----------

describe('permisos de POST /api/ventas/:id/anular', () => {
  test('sin sesión responde 401', async () => {
    const venta = await vender([{ productoId: A.id, cantidad: 1 }]);
    esError(await pedir('POST', `/ventas/${venta.id}/anular`, { cuerpo: { motivo: 'Producto equivocado' }, sesion: null }), 401, 'NO_AUTENTICADO');
  });

  test('el empleado no puede anular (403) y no se toca nada: ni la venta ni el stock', async () => {
    const venta = await vender([{ productoId: A.id, cantidad: 2 }]);
    const stock = await stockDe(A.id);
    esError(await anular(venta.id, 'Producto equivocado', 'empleado'), 403, 'SIN_PERMISO');
    assert.equal((await pedir('GET', `/ventas/${venta.id}`)).json.data.estado, 'registrada');
    assert.equal(await stockDe(A.id), stock);
  });
});

// ---------- Validación ----------

describe('validación', () => {
  test('el motivo es obligatorio, de 5 a 255 caracteres', async () => {
    const venta = await vender([{ productoId: A.id, cantidad: 1 }]);
    for (const cuerpo of [undefined, {}, { motivo: '' }, { motivo: '     ' }, { motivo: 'abcd' }, { motivo: 'x'.repeat(256) }, { motivo: 12345 }]) {
      const r = await pedir('POST', `/ventas/${venta.id}/anular`, { cuerpo });
      esError(r, 400, 'VALIDACION');
      assert.deepEqual(r.json.error.detalles.map((d) => d.campo), ['motivo']);
    }
    assert.equal((await pedir('GET', `/ventas/${venta.id}`)).json.data.estado, 'registrada');
  });

  test('un id que no es número da 400 y una venta que no existe, 404', async () => {
    const malId = await anular('abc');
    esError(malId, 400, 'VALIDACION');
    assert.deepEqual(malId.json.error.detalles.map((d) => d.campo), ['id']);
    esError(await anular(99999999), 404, 'NO_ENCONTRADO');
  });
});

// ---------- Anular ----------

describe('anular una venta', () => {
  test('devuelve la venta completa, marcada como anulada con quién, cuándo y por qué', async () => {
    const venta = await vender();
    const r = await anular(venta.id, '  Producto equivocado  ');
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const anulada = r.json.data;
    assert.equal(anulada.estado, 'anulada');
    assert.equal(anulada.numero, venta.numero);
    assert.equal(anulada.lineas.length, 2);
    assert.ok(anulada.negocio, 'trae los datos para reimprimir la tirilla');
    assert.equal(anulada.total, venta.total, 'los montos de la venta no se tocan');
    assert.equal(anulada.anulacion.por.id, 1);
    assert.ok(anulada.anulacion.en);
    assert.equal(anulada.anulacion.motivo, 'Producto equivocado');
  });

  test('el stock vuelve exacto y cada producto deja un movimiento de ENTRADA con el número de la venta', async () => {
    const stockA = await stockDe(A.id);
    const stockB = await stockDe(B.id);
    const entradasA = (await entradas(A.id)).length;
    const venta = await vender(); // 3 de A y 2 de B
    assert.equal(await stockDe(A.id), stockA - 3);
    assert.equal(await stockDe(B.id), stockB - 2);

    await anular(venta.id);
    assert.equal(await stockDe(A.id), stockA);
    assert.equal(await stockDe(B.id), stockB);
    const movimientosA = await entradas(A.id);
    assert.equal(movimientosA.length, entradasA + 1);
    assert.equal(movimientosA.at(-1).cantidad, 3);
    assert.equal(movimientosA.at(-1).referencia, venta.numero);
    assert.match(movimientosA.at(-1).motivo, /Anulación de la venta/);
  });

  test('la venta no se borra: sigue en el detalle y en el historial como anulada, y ya no sale entre las registradas', async () => {
    const venta = await vender([{ productoId: A.id, cantidad: 1 }]);
    await anular(venta.id, 'Se registró dos veces');
    const detalle = await pedir('GET', `/ventas/${venta.id}`);
    assert.equal(detalle.json.data.anulacion.motivo, 'Se registró dos veces');

    const anuladas = await pedir('GET', '/ventas?estado=anulada&limite=100');
    assert.ok(anuladas.json.data.some((v) => v.id === venta.id));
    const registradas = await pedir('GET', '/ventas?estado=registrada&limite=100');
    assert.ok(!registradas.json.data.some((v) => v.id === venta.id));
  });

  test('una venta anulada no se anula de nuevo (409) y el stock no se devuelve dos veces', async () => {
    const venta = await vender([{ productoId: A.id, cantidad: 2 }]);
    await anular(venta.id);
    const stock = await stockDe(A.id);
    const entradasAntes = (await entradas(A.id)).length;

    esError(await anular(venta.id, 'Otra vez'), 409, 'TRANSICION_INVALIDA');
    assert.equal(await stockDe(A.id), stock);
    assert.equal((await entradas(A.id)).length, entradasAntes);
  });

  test('dos administradores anulando a la vez: una da 200, la otra 409 y el stock se devuelve una sola vez', async () => {
    const stockAntes = await stockDe(A.id);
    const venta = await vender([{ productoId: A.id, cantidad: 4 }]);
    const resultados = await Promise.all([anular(venta.id, 'Anulación simultánea'), anular(venta.id, 'Anulación simultánea')]);
    assert.deepEqual(resultados.map((r) => r.status).sort(), [200, 409]);
    assert.equal(await stockDe(A.id), stockAntes);
  });

  test('se puede anular en cualquier fecha: una venta de hace cuatro meses también', async () => {
    const venta = await vender([{ productoId: A.id, cantidad: 2 }]);
    await pool.query("UPDATE ventas SET creado_en = now() - interval '120 days' WHERE id = $1", [venta.id]);
    assert.equal((await anular(venta.id, 'Cierre de mes corregido')).status, 200);
  });

  test('un producto inactivo también recibe su stock de vuelta', async () => {
    const venta = await vender([{ productoId: B.id, cantidad: 1 }]);
    await pool.query('UPDATE productos SET activo = false WHERE id = $1', [B.id]);
    try {
      const stock = await stockDe(B.id);
      assert.equal((await anular(venta.id, 'Producto ya inactivo')).status, 200);
      assert.equal(await stockDe(B.id), stock + 1);
    } finally {
      await pool.query('UPDATE productos SET activo = true WHERE id = $1', [B.id]);
    }
  });

  test('el stock se suma al actual: si llegó mercancía después de la venta, no se pierde', async () => {
    const venta = await vender([{ productoId: A.id, cantidad: 3 }]);
    await pool.query('UPDATE productos SET stock = stock + 5 WHERE id = $1', [A.id]); // llegó mercancía
    const conLlegada = await stockDe(A.id);
    await anular(venta.id, 'Cliente devolvió todo');
    assert.equal(await stockDe(A.id), conLlegada + 3);
  });
});

// ---------- Actividad ----------

describe('actividad del Dashboard', () => {
  test('la anulación queda registrada con el número y el valor de la venta', async () => {
    const venta = await vender([{ productoId: A.id, cantidad: 1 }]);
    await anular(venta.id);
    const filas = (await pool.query(
      "SELECT descripcion FROM actividad WHERE id > $1 AND tipo = 'venta_anulada' AND descripcion LIKE $2",
      [actividadBase, `%${venta.numero}%`]
    )).rows;
    assert.equal(filas.length, 1);
    assert.match(filas[0].descripcion, /^Anuló la venta V-\d{6} por \$/);
  });
});
