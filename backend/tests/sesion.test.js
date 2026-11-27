// Aislamiento de sesión: las respuestas de la API no se guardan en caché,
// para que el navegador nunca muestre a una cuenta lo que respondió para otra.
//
// Cómo ejecutarlas, desde backend/:   npm test

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { pool } from '../config/db.js';
import app from '../app.js';

let servidor;
let base;

before(async () => {
  servidor = app.listen(0);
  await new Promise((resolver) => servidor.once('listening', resolver));
  base = `http://127.0.0.1:${servidor.address().port}`;
});

after(async () => {
  await new Promise((resolver) => servidor.close(resolver));
  await pool.end();
});

test('GET /api/auth/me responde con Cache-Control: no-store', async () => {
  const respuesta = await fetch(`${base}/api/auth/me`);
  assert.equal(respuesta.status, 401);
  assert.equal(respuesta.headers.get('cache-control'), 'no-store');
});

test('las demás rutas de la API, incluidos los errores, tampoco se guardan', async () => {
  for (const ruta of ['/api/health', '/api/productos', '/api/no-existe']) {
    const respuesta = await fetch(`${base}${ruta}`);
    assert.equal(respuesta.headers.get('cache-control'), 'no-store', ruta);
  }
});
