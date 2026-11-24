import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import cookieParser from 'cookie-parser';
import jwt from 'jsonwebtoken';
import { pool } from '../config/db.js';
import dashboardRoutes from '../routes/dashboard.js';
import { obtenerResumen } from '../services/dashboard.js';

process.env.JWT_SECRET ||= 'secreto-solo-para-pruebas';

const queryOriginal = pool.query;

// Cambia la consulta a la base por una falsa mientras corre `ejecutar`.
const conConsulta = async (consulta, ejecutar) => {
  pool.query = consulta;
  try {
    return await ejecutar();
  } finally {
    pool.query = queryOriginal;
  }
};

after(async () => {
  pool.query = queryOriginal;
  await pool.end();
});

describe('obtenerResumen (servicio)', () => {
  test('convierte las columnas de la base a los nombres del contrato', async () => {
    const filaFalsa = { total: 120, en_stock: 95, stock_bajo: 18, agotados: 7 };
    const resumen = await conConsulta(async () => ({ rows: [filaFalsa] }), obtenerResumen);

    assert.deepEqual(resumen, { totalProductos: 120, enStock: 95, stockBajo: 18, agotados: 7 });
  });

  test('cuenta solo productos activos y usa los umbrales del contrato', async () => {
    let sql = '';
    await conConsulta(async (consulta) => {
      sql = consulta;
      return { rows: [{ total: 0, en_stock: 0, stock_bajo: 0, agotados: 0 }] };
    }, obtenerResumen);

    assert.match(sql, /WHERE activo = true/);
    assert.match(sql, /stock >= 6/);
    assert.match(sql, /stock BETWEEN 1 AND 5/);
    assert.match(sql, /stock = 0/);
  });

  test('con la base real, las tres categorías suman el total', async () => {
    const r = await obtenerResumen();
    assert.equal(r.enStock + r.stockBajo + r.agotados, r.totalProductos);
  });
});

describe('GET /api/dashboard/resumen (ruta)', () => {
  let servidor;
  let url;

  before(async () => {
    const app = express();
    app.use(cookieParser());
    app.use('/api/dashboard', dashboardRoutes);
    await new Promise((listo) => { servidor = app.listen(0, listo); });
    url = `http://localhost:${servidor.address().port}/api/dashboard/resumen`;
  });

  after(() => servidor.close());

  const sesionDe = (usuarioId) =>
    `ferro_token=${jwt.sign({ sub: String(usuarioId) }, process.env.JWT_SECRET)}`;

  test('sin sesión responde 401', async () => {
    const respuesta = await fetch(url);
    assert.equal(respuesta.status, 401);
    assert.equal((await respuesta.json()).error.codigo, 'NO_AUTENTICADO');
  });

  test('con sesión responde 200 con los cuatro contadores numéricos', async () => {
    const [{ id }] = (await pool.query('SELECT id FROM usuarios WHERE activo = true LIMIT 1')).rows;
    const respuesta = await fetch(url, { headers: { Cookie: sesionDe(id) } });
    const { data } = await respuesta.json();

    assert.equal(respuesta.status, 200);
    assert.deepEqual(Object.keys(data), ['totalProductos', 'enStock', 'stockBajo', 'agotados']);
    for (const valor of Object.values(data)) assert.equal(typeof valor, 'number');
  });
});
