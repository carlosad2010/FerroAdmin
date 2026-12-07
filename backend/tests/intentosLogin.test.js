import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { pool } from '../config/db.js';
import { loginUsuario } from '../controllers/auth.js';
import { segundosDeBloqueo, registrarFallo, limpiarFallos } from '../services/intentosLogin.js';

// T64: limite de intentos de login. Usa la tabla intentos_login de la base real,
// con correos unicos (prefijo t64-) que se borran al terminar.

const correo = () => `t64-${Math.random().toString(36).slice(2)}@prueba.test`;
const IP = '203.0.113.7';

const fallar = async (email, ip, veces) => {
  for (let i = 0; i < veces; i += 1) await registrarFallo(email, ip);
};

const crearRes = () => ({
  cabeceras: {},
  set(nombre, valor) { this.cabeceras[nombre] = valor; return this; },
  status(codigo) { this.codigo = codigo; return this; },
  json(cuerpo) { this.cuerpo = cuerpo; return this; },
});

after(async () => {
  await pool.query("DELETE FROM intentos_login WHERE clave LIKE 't64-%'");
  await pool.end();
});

test('sin fallos no hay bloqueo', async () => {
  assert.equal(await segundosDeBloqueo(correo(), IP), 0);
});

test('con 4 fallos todavia se puede intentar; con el 5.o se bloquea', async () => {
  const email = correo();
  await fallar(email, IP, 4);
  assert.equal(await segundosDeBloqueo(email, IP), 0);

  await registrarFallo(email, IP);
  const espera = await segundosDeBloqueo(email, IP);
  assert.ok(espera > 0 && espera <= 15 * 60, `espera inesperada: ${espera}`);
});

test('el bloqueo es por correo y por IP: otro correo u otra IP no se ven afectados', async () => {
  const email = correo();
  await fallar(email, IP, 5);
  assert.ok((await segundosDeBloqueo(email, IP)) > 0);
  assert.equal(await segundosDeBloqueo(correo(), IP), 0);
  assert.equal(await segundosDeBloqueo(email, '198.51.100.9'), 0);
});

test('el correo se compara sin importar mayusculas ni espacios', async () => {
  const email = correo();
  await fallar(email, IP, 5);
  assert.ok((await segundosDeBloqueo(`  ${email.toUpperCase()} `, IP)) > 0);
});

test('un login correcto limpia los fallos', async () => {
  const email = correo();
  await fallar(email, IP, 3);
  await limpiarFallos(email, IP);
  await fallar(email, IP, 4);
  assert.equal(await segundosDeBloqueo(email, IP), 0);
});

test('los fallos de hace mas de 15 minutos ya no cuentan', async () => {
  const email = correo();
  const clave = `${email}|${IP}`;
  for (let i = 0; i < 5; i += 1) {
    await pool.query(
      "INSERT INTO intentos_login (clave, creado_en) VALUES ($1, now() - interval '16 minutes')",
      [clave]
    );
  }
  assert.equal(await segundosDeBloqueo(email, IP), 0);
});

test('el login responde 429 con Retry-After antes de revisar el CAPTCHA', async () => {
  const email = correo();
  await fallar(email, IP, 5);

  const req = {
    body: { email, password: 'cualquiera' }, // sin captchaId: si llegara al CAPTCHA daria 400
    headers: { 'x-forwarded-for': `${IP}, 10.0.0.1` },
    ip: '::1',
  };
  const res = crearRes();
  await loginUsuario(req, res);

  assert.equal(res.codigo, 429);
  assert.equal(res.cuerpo.error.codigo, 'DEMASIADOS_INTENTOS');
  assert.match(res.cuerpo.error.mensaje, /minuto/);
  assert.ok(Number(res.cabeceras['Retry-After']) > 0);
});