// Pruebas del reporte de ventas y ranking (T60, CONTRATO_API.md §5.14).
// Llaman a GET /api/dashboard/ventas por HTTP con el Administrador (el usuario 1
// del seed) y Empleados de prueba.
//
// Cómo ejecutarlas, desde backend/:   npm test
// Requisitos: backend/.env con DATABASE_URL y la base cargada con sql/setup.sql y sql/seed.sql.
// Las ventas se insertan directamente en marzo de 2001, un periodo que ninguna
// otra prueba usa, para que los totales no dependan de lo que haya en la base.
// Al terminar se borran las ventas y los usuarios creados.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import cookieParser from 'cookie-parser';
import jwt from 'jsonwebtoken';
import { pool } from '../config/db.js';
import dashboardRoutes from '../routes/dashboard.js';
import { hoyEnColombia } from '../controllers/dashboard.js';

process.env.JWT_SECRET ||= 'secreto-solo-para-pruebas';

const PREFIJO = 'T60 prueba';
const MARZO = 'desde=2001-03-01&hasta=2001-03-31';

let servidor;
let base;
const cookies = {};
const usuarios = {}; // clave -> id
const ventas = []; // ids de las ventas insertadas

const crearEmpleado = async (nombre) => {
  const r = await pool.query(
    `INSERT INTO usuarios (nombre, email, password_hash, rol, es_empleado, activo)
     VALUES ($1, $2, 'hash-de-prueba', 'empleado', true, true) RETURNING id`,
    [`${PREFIJO} ${nombre}`, `t60.${nombre}.${Date.now()}@ejemplo.com`]
  );
  return r.rows[0].id;
};

// creadoEn con zona horaria explícita, por ejemplo '2001-03-10 12:00-05' (hora de Colombia).
const insertarVenta = async (quien, total, creadoEn, estado = 'registrada') => {
  const r = await pool.query(
    `INSERT INTO ventas (usuario_id, subtotal, descuento, base, iva, total, medio_pago, creado_en, estado)
     VALUES ($1, $2, 0, $2, 0, $2, 'tarjeta', $3, $4) RETURNING id`,
    [usuarios[quien], total, creadoEn, estado]
  );
  ventas.push(r.rows[0].id);
};

async function reporte(consulta = '', como = 'admin') {
  const headers = como ? { Cookie: cookies[como] } : {};
  const r = await fetch(`${base}/dashboard/ventas${consulta ? `?${consulta}` : ''}`, { headers });
  return { status: r.status, json: await r.json() };
}

function esValidacion(r, campo) {
  assert.equal(r.status, 400, JSON.stringify(r.json));
  assert.equal(r.json.error.codigo, 'VALIDACION');
  assert.deepEqual(r.json.error.detalles.map((d) => d.campo), [campo]);
}

before(async () => {
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api/dashboard', dashboardRoutes);
  await new Promise((listo) => {
    servidor = app.listen(0, listo);
  });
  base = `http://localhost:${servidor.address().port}/api`;

  usuarios.admin = 1;
  for (const nombre of ['ana', 'beto', 'carla', 'dani', 'eva', 'fede']) {
    usuarios[nombre] = await crearEmpleado(nombre);
  }
  for (const [clave, id] of Object.entries(usuarios)) {
    cookies[clave] = `ferro_token=${jwt.sign({ sub: id }, process.env.JWT_SECRET, { expiresIn: '5m' })}`;
  }

  // Marzo de 2001 (hora de Colombia, UTC-5):
  //   ana    3 ventas = 300.000 (una de ellas el 31 a las 23:30) + 1 anulada de 999.999
  //   beto   2 ventas = 250.001 (una el 1.º a las 00:10)
  //   carla  1 venta  = 200.000
  //   dani   1 venta  = 150.000
  //   eva    1 venta  = 100.000
  //   fede   1 venta  =  50.000 (sexto: no entra al ranking)
  //   admin  1 venta  =  10.000 (séptimo)
  // Fuera del periodo: ana el 28 de febrero a las 23:50 y el 1.º de abril a las 00:05.
  await insertarVenta('ana', 100000, '2001-03-05 10:00-05');
  await insertarVenta('ana', 100000, '2001-03-15 10:00-05');
  await insertarVenta('ana', 100000, '2001-03-31 23:30-05');
  await insertarVenta('ana', 999999, '2001-03-20 10:00-05', 'anulada');
  await insertarVenta('beto', 125000, '2001-03-01 00:10-05');
  await insertarVenta('beto', 125001, '2001-03-12 10:00-05');
  await insertarVenta('carla', 200000, '2001-03-10 10:00-05');
  await insertarVenta('dani', 150000, '2001-03-11 10:00-05');
  await insertarVenta('eva', 100000, '2001-03-12 10:00-05');
  await insertarVenta('fede', 50000, '2001-03-13 10:00-05');
  await insertarVenta('admin', 10000, '2001-03-14 10:00-05');
  await insertarVenta('ana', 777777, '2001-02-28 23:50-05');
  await insertarVenta('ana', 777777, '2001-04-01 00:05-05');
});

after(async () => {
  await pool.query('DELETE FROM ventas WHERE id = ANY($1)', [ventas]);
  const empleados = Object.entries(usuarios).filter(([clave]) => clave !== 'admin').map(([, id]) => id);
  await pool.query('DELETE FROM usuarios WHERE id = ANY($1)', [empleados]);
  await new Promise((listo) => servidor.close(listo));
  await pool.end();
});

test('el administrador ve los totales de todos y el ranking de los 5 primeros', async () => {
  const r = await reporte(MARZO);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  const d = r.json.data;

  assert.deepEqual(d.periodo, { desde: '2001-03-01', hasta: '2001-03-31' });
  // 300.000 + 250.001 + 200.000 + 150.000 + 100.000 + 50.000 + 10.000
  assert.equal(d.totalVentas, 1060001);
  assert.equal(d.numeroVentas, 10);
  assert.equal(d.ticketPromedio, 106000); // 106.000,1 redondeado
  assert.equal(d.ventasAnuladas, 1);

  assert.deepEqual(
    d.ranking.map((f) => [f.posicion, f.usuarioId, f.numeroVentas, f.total]),
    [
      [1, usuarios.ana, 3, 300000], // la anulada no suma
      [2, usuarios.beto, 2, 250001],
      [3, usuarios.carla, 1, 200000],
      [4, usuarios.dani, 1, 150000],
      [5, usuarios.eva, 1, 100000],
    ]
  );
  assert.equal(d.ranking[0].nombre, `${PREFIJO} ana`);
});

test('los días del periodo son días en hora de Colombia', async () => {
  // Solo el 31 de marzo: la venta de ana a las 23:30 (04:30 del 1.º de abril en UTC).
  const ultimo = await reporte(`desde=2001-03-31&hasta=2001-03-31&usuarioId=${usuarios.ana}`);
  assert.equal(ultimo.json.data.totalVentas, 100000);

  // Solo el 1.º de marzo: la de beto a las 00:10 (05:10 en UTC), no la de ana del 28 de febrero.
  const primero = await reporte('desde=2001-03-01&hasta=2001-03-01');
  assert.equal(primero.json.data.numeroVentas, 1);
  assert.equal(primero.json.data.ranking[0].usuarioId, usuarios.beto);
});

test('con usuarioId el administrador ve los totales de ese vendedor, y el ranking no cambia', async () => {
  const todos = await reporte(MARZO);
  const r = await reporte(`${MARZO}&usuarioId=${usuarios.ana}`);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.data.totalVentas, 300000);
  assert.equal(r.json.data.numeroVentas, 3);
  assert.equal(r.json.data.ticketPromedio, 100000);
  assert.equal(r.json.data.ventasAnuladas, 1);
  assert.deepEqual(r.json.data.ranking, todos.json.data.ranking);
});

test('el empleado recibe solo sus totales (se ignora usuarioId), pero sí el ranking', async () => {
  const r = await reporte(`${MARZO}&usuarioId=${usuarios.ana}`, 'beto');
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.data.totalVentas, 250001);
  assert.equal(r.json.data.numeroVentas, 2);
  assert.equal(r.json.data.ticketPromedio, 125001); // 125.000,5 redondeado hacia arriba
  assert.equal(r.json.data.ventasAnuladas, 0);
  assert.equal(r.json.data.ranking.length, 5);

  // Un usuarioId mal escrito tampoco le da error: se ignora.
  const malo = await reporte(`${MARZO}&usuarioId=abc`, 'beto');
  assert.equal(malo.status, 200);
  assert.equal(malo.json.data.totalVentas, 250001);
});

test('un periodo sin ventas responde en cero, sin dividir por cero', async () => {
  const r = await reporte('desde=2001-06-01&hasta=2001-06-30');
  assert.equal(r.status, 200);
  assert.deepEqual(r.json.data, {
    periodo: { desde: '2001-06-01', hasta: '2001-06-30' },
    totalVentas: 0,
    numeroVentas: 0,
    ticketPromedio: 0,
    ventasAnuladas: 0,
    ranking: [],
  });
});

test('periodo por defecto: este mes hasta hoy; con solo hasta, desde es el 1.º de ese mes', async () => {
  const hoy = hoyEnColombia();
  const r = await reporte();
  assert.equal(r.status, 200);
  assert.deepEqual(r.json.data.periodo, { desde: `${hoy.slice(0, 7)}-01`, hasta: hoy });

  const soloHasta = await reporte('hasta=2001-03-15');
  assert.deepEqual(soloHasta.json.data.periodo, { desde: '2001-03-01', hasta: '2001-03-15' });
  // ana 2 (05 y 15) + beto 2 + carla + dani + eva + fede + admin
  assert.equal(soloHasta.json.data.numeroVentas, 9);

  const soloDesde = await reporte('desde=2001-03-31');
  assert.deepEqual(soloDesde.json.data.periodo, { desde: '2001-03-31', hasta: hoy });
});

test('hoyEnColombia usa la hora de Colombia, no la del servidor', () => {
  // 03:00 UTC del 1.º de diciembre son las 22:00 del 30 de noviembre en Colombia.
  assert.equal(hoyEnColombia(new Date('2026-12-01T03:00:00Z')), '2026-11-30');
  assert.equal(hoyEnColombia(new Date('2026-12-01T05:00:00Z')), '2026-12-01');
});

test('parámetros inválidos responden 400 VALIDACION', async () => {
  esValidacion(await reporte('desde=2001-02-30'), 'desde');
  esValidacion(await reporte('hasta=01-03-2001'), 'hasta');
  esValidacion(await reporte('desde=2001-03-31&hasta=2001-03-01'), 'hasta');
  esValidacion(await reporte('desde=2999-01-01'), 'desde'); // posterior a hoy
  esValidacion(await reporte('usuarioId=abc'), 'usuarioId');
  esValidacion(await reporte('usuarioId=0'), 'usuarioId');
});

test('sin sesión responde 401', async () => {
  const r = await reporte(MARZO, null);
  assert.equal(r.status, 401);
  assert.equal(r.json.error.codigo, 'NO_AUTENTICADO');
});
