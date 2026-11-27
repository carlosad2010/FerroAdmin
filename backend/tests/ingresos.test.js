// Pruebas de ingresos de mercancía (T65, CONTRATO_API.md §5.13 y §6.1).
// Llaman a las rutas reales por HTTP con un Administrador (el usuario 1) y un Empleado de prueba.
// Es la API que cambia el inventario, así que se comprueba el stock, los movimientos de inventario
// y el estado del pedido después de cada operación.
//
// Cómo ejecutarlas, desde backend/:   npm test
// Requisitos: backend/.env con DATABASE_URL, el usuario 1 como administrador y una categoría.
// Crean un proveedor, dos productos, un empleado y pedidos "T65 prueba", y lo borran todo al terminar.

import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import cookieParser from 'cookie-parser';
import jwt from 'jsonwebtoken';
import { pool } from '../config/db.js';
import ingresosRoutes from '../routes/ingresos.js';
import { crearPedido, obtenerPedido } from '../services/pedidos.js';
import { listarIngresos, registrarIngreso } from '../services/ingresos.js';

process.env.JWT_SECRET ||= 'secreto-solo-para-pruebas';

const PREFIJO = 'T65 prueba';
const CAMPOS_INGRESO = [
  'id', 'numero', 'pedido', 'proveedor', 'recibidoPor', 'remision', 'observaciones',
  'estado', 'lineas', 'creadoEn', 'anulacion',
];

let servidor;
let base;
let cookieAdmin;
let cookieEmpleado;
let empleadoId;
let proveedorId;
let A; // producto con stock inicial 10
let B; // producto con stock inicial 0
let actividadBase;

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
const stockDe = async (id) => (await pool.query('SELECT stock FROM productos WHERE id = $1', [id])).rows[0].stock;
const estadoPedido = async (id) => (await pool.query('SELECT estado FROM pedidos WHERE id = $1', [id])).rows[0].estado;
const movimientos = async (productoId, tipo) =>
  (await pool.query('SELECT cantidad, referencia FROM movimientos_inventario WHERE producto_id = $1 AND tipo_movimiento = $2 ORDER BY id', [productoId, tipo])).rows;

// Un pedido de 20 de A y 5 de B, ya enviado al proveedor (por defecto).
async function nuevoPedido(estado = 'enviado', items = [{ productoId: A.id, cantidad: 20 }, { productoId: B.id, cantidad: 5 }]) {
  const pedido = await crearPedido({ proveedorId, notas: null, items }, { usuarioId: 1 });
  if (estado !== 'borrador') await pool.query('UPDATE pedidos SET estado = $1 WHERE id = $2', [estado, pedido.id]);
  return pedido;
}

const cuerpoIngreso = (pedidoId, extra = {}) => ({
  pedidoId,
  remision: 'FV-10234',
  observaciones: 'Llegó una caja golpeada',
  lineas: [{ productoId: A.id, cantidadRecibida: 12 }],
  ...extra,
});

async function registrar(cuerpo, sesion = 'admin') {
  const r = await pedir('POST', '/ingresos', { cuerpo, sesion });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  return r.json.data;
}

before(async () => {
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api/ingresos', ingresosRoutes);
  await new Promise((listo) => {
    servidor = app.listen(0, listo);
  });
  base = `http://localhost:${servidor.address().port}/api`;
  cookieAdmin = `ferro_token=${jwt.sign({ sub: 1 }, process.env.JWT_SECRET, { expiresIn: '5m' })}`;

  actividadBase = (await pool.query('SELECT COALESCE(max(id), 0)::int AS m FROM actividad')).rows[0].m;

  const empleado = await pool.query(
    `INSERT INTO usuarios (nombre, email, password_hash, rol, es_empleado, activo)
     VALUES ($1, $2, 'hash-de-prueba', 'empleado', true, true) RETURNING id`,
    [`${PREFIJO} empleado`, `t65.empleado.${Date.now()}@ejemplo.com`]
  );
  empleadoId = empleado.rows[0].id;
  cookieEmpleado = `ferro_token=${jwt.sign({ sub: empleadoId }, process.env.JWT_SECRET, { expiresIn: '5m' })}`;

  const proveedor = await pool.query(
    `INSERT INTO proveedores (tipo_persona, tipo_documento, numero_documento, razon_social, correo)
     VALUES ('empresa', 'CE', $1, $2, 'ventas@t65.co') RETURNING id`,
    [`9${String(Date.now()).slice(-9)}`, `${PREFIJO} Distribuidora`]
  );
  proveedorId = proveedor.rows[0].id;

  const categoria = (await pool.query('SELECT id FROM categorias LIMIT 1')).rows[0].id;
  const producto = async (nombre, stock) =>
    (await pool.query(
      'INSERT INTO productos (nombre, categoria_id, precio, stock) VALUES ($1, $2, 1000, $3) RETURNING id, nombre',
      [`${PREFIJO} ${nombre} ${Date.now()}`, categoria, stock]
    )).rows[0];
  A = await producto('A', 10);
  B = await producto('B', 0);
});

after(async () => {
  await pool.query('DELETE FROM ingresos WHERE pedido_id IN (SELECT id FROM pedidos WHERE proveedor_id = $1)', [proveedorId]);
  await pool.query('DELETE FROM pedidos WHERE proveedor_id = $1', [proveedorId]);
  await pool.query('DELETE FROM movimientos_inventario WHERE producto_id = ANY($1)', [[A.id, B.id]]);
  await pool.query('DELETE FROM productos WHERE id = ANY($1)', [[A.id, B.id]]);
  await pool.query("DELETE FROM actividad WHERE id > $1 AND (tipo LIKE 'ingreso_%' OR tipo LIKE 'pedido_%')", [actividadBase]);
  await pool.query('DELETE FROM proveedores WHERE id = $1', [proveedorId]);
  await pool.query('DELETE FROM usuarios WHERE id = $1', [empleadoId]);
  await new Promise((listo) => servidor.close(listo));
  await pool.end();
});

// ---------- Permisos ----------

describe('permisos de /api/ingresos', () => {
  test('sin sesión responde 401', async () => {
    esError(await pedir('GET', '/ingresos', { sesion: null }), 401, 'NO_AUTENTICADO');
  });

  test('el empleado puede ver y registrar ingresos', async () => {
    assert.equal((await pedir('GET', '/ingresos', { sesion: 'empleado' })).status, 200);
    const pedido = await nuevoPedido();
    const ingreso = await registrar(cuerpoIngreso(pedido.id, { lineas: [{ productoId: A.id, cantidadRecibida: 2 }] }), 'empleado');
    assert.equal(ingreso.recibidoPor.id, empleadoId);
  });

  test('el empleado no puede anular (403) y el ingreso sigue registrado', async () => {
    const pedido = await nuevoPedido();
    const ingreso = await registrar(cuerpoIngreso(pedido.id));
    esError(await pedir('POST', `/ingresos/${ingreso.id}/anular`, { cuerpo: { motivo: 'Me equivoqué' }, sesion: 'empleado' }), 403, 'SIN_PERMISO');
    assert.equal((await pedir('GET', `/ingresos/${ingreso.id}`)).json.data.estado, 'registrado');
  });
});

// ---------- Registrar ----------

describe('POST /api/ingresos', () => {
  test('registra un ingreso: documento I- con la forma del contrato y sus líneas', async () => {
    const pedido = await nuevoPedido();
    const ingreso = await registrar(cuerpoIngreso(pedido.id));
    assert.deepEqual(Object.keys(ingreso), CAMPOS_INGRESO);
    assert.match(ingreso.numero, /^I-\d{6}$/);
    assert.equal(ingreso.estado, 'registrado');
    assert.equal(ingreso.anulacion, null);
    assert.deepEqual(ingreso.pedido, { id: pedido.id, numero: pedido.numero });
    assert.equal(ingreso.proveedor.nombre, `${PREFIJO} Distribuidora`);
    assert.equal(ingreso.recibidoPor.id, 1);
    assert.equal(ingreso.remision, 'FV-10234');
    assert.equal(ingreso.observaciones, 'Llegó una caja golpeada');
    assert.deepEqual(ingreso.lineas, [
      { productoId: A.id, nombre: A.nombre, cantidadPedida: 20, pendienteAntes: 20, cantidadRecibida: 12 },
    ]);
  });

  test('suma al stock solo lo recibido y deja un movimiento de ENTRADA con el número del ingreso', async () => {
    const pedido = await nuevoPedido();
    const antes = await stockDe(A.id);
    const entradasAntes = (await movimientos(A.id, 'ENTRADA')).length;
    const ingreso = await registrar(cuerpoIngreso(pedido.id));

    assert.equal(await stockDe(A.id), antes + 12);
    const entradas = await movimientos(A.id, 'ENTRADA');
    assert.equal(entradas.length, entradasAntes + 1);
    assert.deepEqual(entradas.at(-1), { cantidad: 12, referencia: ingreso.numero });
  });

  test('una recepción parcial deja el pedido recibido_parcial y lo recibido y pendiente se calculan', async () => {
    const pedido = await nuevoPedido();
    await registrar(cuerpoIngreso(pedido.id));
    assert.equal(await estadoPedido(pedido.id), 'recibido_parcial');
    const lineas = (await obtenerPedido(pedido.id)).lineas;
    assert.deepEqual(
      lineas.map((l) => [l.productoId, l.cantidadRecibida, l.pendiente]),
      [[A.id, 12, 8], [B.id, 0, 5]]
    );
  });

  test('varios ingresos hasta completar: parcial, parcial y al final recibido', async () => {
    const pedido = await nuevoPedido();
    await registrar(cuerpoIngreso(pedido.id, { lineas: [{ productoId: A.id, cantidadRecibida: 12 }] }));
    const segundo = await registrar(cuerpoIngreso(pedido.id, { lineas: [{ productoId: A.id, cantidadRecibida: 8 }, { productoId: B.id, cantidadRecibida: 0 }] }));
    assert.equal(segundo.lineas[0].pendienteAntes, 8);
    assert.equal(await estadoPedido(pedido.id), 'recibido_parcial', 'falta B');

    await registrar(cuerpoIngreso(pedido.id, { lineas: [{ productoId: B.id, cantidadRecibida: 5 }] }));
    assert.equal(await estadoPedido(pedido.id), 'recibido');
  });

  test('las líneas con 0 quedan en el documento como constancia, sin tocar el stock', async () => {
    const pedido = await nuevoPedido();
    const stockB = await stockDe(B.id);
    const entradasB = (await movimientos(B.id, 'ENTRADA')).length;
    const ingreso = await registrar(cuerpoIngreso(pedido.id, { lineas: [{ productoId: A.id, cantidadRecibida: 3 }, { productoId: B.id, cantidadRecibida: 0 }] }));
    assert.equal(ingreso.lineas.length, 2);
    assert.equal(ingreso.lineas[1].cantidadRecibida, 0);
    assert.equal(await stockDe(B.id), stockB);
    assert.equal((await movimientos(B.id, 'ENTRADA')).length, entradasB);
  });

  test('remisión y observaciones son opcionales: vacías quedan en null', async () => {
    const pedido = await nuevoPedido();
    const ingreso = await registrar(cuerpoIngreso(pedido.id, { remision: '   ', observaciones: undefined }));
    assert.equal(ingreso.remision, null);
    assert.equal(ingreso.observaciones, null);
  });

  test('cuerpo vacío: informa pedidoId y lineas a la vez', async () => {
    const r = await pedir('POST', '/ingresos', { cuerpo: {} });
    esError(r, 400, 'VALIDACION');
    assert.deepEqual(camposConError(r), ['pedidoId', 'lineas']);
  });

  test('los errores de cada línea dicen cuál es: lineas[i].campo', async () => {
    const pedido = await nuevoPedido();
    const r = await pedir('POST', '/ingresos', {
      cuerpo: cuerpoIngreso(pedido.id, { lineas: [{ productoId: A.id, cantidadRecibida: -1 }, { productoId: 'x', cantidadRecibida: 2 }, { productoId: B.id, cantidadRecibida: 1.5 }, 7] }),
    });
    esError(r, 400, 'VALIDACION');
    assert.deepEqual(camposConError(r), ['lineas[0].cantidadRecibida', 'lineas[1].productoId', 'lineas[2].cantidadRecibida', 'lineas[3]']);
  });

  test('un producto repetido se rechaza, y todas las líneas en 0 también', async () => {
    const pedido = await nuevoPedido();
    const repetido = await pedir('POST', '/ingresos', {
      cuerpo: cuerpoIngreso(pedido.id, { lineas: [{ productoId: A.id, cantidadRecibida: 1 }, { productoId: A.id, cantidadRecibida: 1 }] }),
    });
    esError(repetido, 400, 'VALIDACION');
    assert.deepEqual(camposConError(repetido), ['lineas[1].productoId']);

    const ceros = await pedir('POST', '/ingresos', {
      cuerpo: cuerpoIngreso(pedido.id, { lineas: [{ productoId: A.id, cantidadRecibida: 0 }, { productoId: B.id, cantidadRecibida: 0 }] }),
    });
    esError(ceros, 400, 'VALIDACION');
    assert.deepEqual(camposConError(ceros), ['lineas']);
  });

  test('límites: pedidoId como texto, remisión y observaciones largas, más de 100 líneas', async () => {
    const pedido = await nuevoPedido();
    assert.deepEqual(camposConError(await pedir('POST', '/ingresos', { cuerpo: cuerpoIngreso('8') })), ['pedidoId']);
    assert.deepEqual(camposConError(await pedir('POST', '/ingresos', { cuerpo: cuerpoIngreso(pedido.id, { remision: 'x'.repeat(61) }) })), ['remision']);
    assert.deepEqual(camposConError(await pedir('POST', '/ingresos', { cuerpo: cuerpoIngreso(pedido.id, { observaciones: 'x'.repeat(501) }) })), ['observaciones']);
    const muchas = Array.from({ length: 101 }, (_, i) => ({ productoId: i + 1, cantidadRecibida: 1 }));
    assert.deepEqual(camposConError(await pedir('POST', '/ingresos', { cuerpo: cuerpoIngreso(pedido.id, { lineas: muchas }) })), ['lineas']);
  });

  test('no se puede recibir más de lo pendiente (400) y el mensaje dice cuánto queda', async () => {
    const pedido = await nuevoPedido();
    await registrar(cuerpoIngreso(pedido.id)); // quedan 8
    const r = await pedir('POST', '/ingresos', { cuerpo: cuerpoIngreso(pedido.id, { lineas: [{ productoId: A.id, cantidadRecibida: 9 }] }) });
    esError(r, 400, 'VALIDACION');
    assert.deepEqual(camposConError(r), ['lineas[0].cantidadRecibida']);
    assert.match(r.json.error.detalles[0].mensaje, /Solo quedan 8/);
  });

  test('un producto que no es del pedido se rechaza (400)', async () => {
    const pedido = await nuevoPedido('enviado', [{ productoId: A.id, cantidad: 4 }]);
    const r = await pedir('POST', '/ingresos', { cuerpo: cuerpoIngreso(pedido.id, { lineas: [{ productoId: B.id, cantidadRecibida: 1 }] }) });
    esError(r, 400, 'VALIDACION');
    assert.deepEqual(camposConError(r), ['lineas[0].productoId']);
  });

  test('si algo falla no se guarda nada: ni ingreso, ni stock, ni cambio en el pedido', async () => {
    const pedido = await nuevoPedido();
    const stockAntes = await stockDe(A.id);
    await pedir('POST', '/ingresos', {
      cuerpo: cuerpoIngreso(pedido.id, { lineas: [{ productoId: A.id, cantidadRecibida: 5 }, { productoId: B.id, cantidadRecibida: 99 }] }),
    });
    assert.equal(await stockDe(A.id), stockAntes);
    assert.equal((await listarIngresos({ pedidoId: pedido.id, pagina: 1, limite: 20 })).meta.total, 0);
    assert.equal(await estadoPedido(pedido.id), 'enviado');
  });

  test('solo se recibe de un pedido enviado o recibido parcial: borrador, cancelado y recibido dan 409', async () => {
    for (const estado of ['borrador', 'cancelado', 'recibido']) {
      const pedido = await nuevoPedido(estado);
      esError(await pedir('POST', '/ingresos', { cuerpo: cuerpoIngreso(pedido.id) }), 409, 'TRANSICION_INVALIDA');
    }
  });

  test('un pedido que no existe responde 404', async () => {
    esError(await pedir('POST', '/ingresos', { cuerpo: cuerpoIngreso(99999999) }), 404, 'NO_ENCONTRADO');
  });

  test('dos recepciones a la vez del mismo pedido: solo una pasa y el stock sube una sola vez', async () => {
    const pedido = await nuevoPedido('enviado', [{ productoId: A.id, cantidad: 7 }]);
    const stockAntes = await stockDe(A.id);
    const datos = { pedidoId: pedido.id, remision: null, observaciones: null, lineas: [{ productoId: A.id, cantidadRecibida: 7 }] };
    const resultados = await Promise.allSettled([
      registrarIngreso(datos, { usuarioId: 1 }),
      registrarIngreso(datos, { usuarioId: 1 }),
    ]);
    assert.equal(resultados.filter((r) => r.status === 'fulfilled').length, 1);
    assert.equal(await stockDe(A.id), stockAntes + 7);
    assert.equal(await estadoPedido(pedido.id), 'recibido');
  });
});

// ---------- Leer ----------

describe('GET /api/ingresos', () => {
  test('la lista trae data y meta, los más nuevos primero y sin líneas', async () => {
    const pedido = await nuevoPedido();
    const primero = await registrar(cuerpoIngreso(pedido.id, { lineas: [{ productoId: A.id, cantidadRecibida: 1 }] }));
    const segundo = await registrar(cuerpoIngreso(pedido.id, { lineas: [{ productoId: A.id, cantidadRecibida: 1 }] }));
    const r = await pedir('GET', `/ingresos?pedidoId=${pedido.id}`, { sesion: 'empleado' });
    assert.equal(r.status, 200);
    assert.deepEqual(Object.keys(r.json.meta), ['total', 'pagina', 'limite', 'totalPaginas']);
    assert.deepEqual(r.json.data.map((i) => i.id), [segundo.id, primero.id]);
    assert.ok(r.json.data.every((i) => !('lineas' in i)));
  });

  test('los filtros pedidoId, proveedorId, estado y desde/hasta funcionan', async () => {
    const pedido = await nuevoPedido();
    const ingreso = await registrar(cuerpoIngreso(pedido.id, { lineas: [{ productoId: A.id, cantidadRecibida: 1 }] }));
    const hoy = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Bogota' });

    assert.equal((await pedir('GET', `/ingresos?pedidoId=${pedido.id}&estado=registrado`)).json.meta.total, 1);
    assert.equal((await pedir('GET', `/ingresos?pedidoId=${pedido.id}&estado=anulado`)).json.meta.total, 0);
    assert.ok((await pedir('GET', `/ingresos?proveedorId=${proveedorId}&limite=100`)).json.data.some((i) => i.id === ingreso.id));
    assert.equal((await pedir('GET', `/ingresos?pedidoId=${pedido.id}&desde=${hoy}&hasta=${hoy}`)).json.meta.total, 1);
    assert.equal((await pedir('GET', `/ingresos?pedidoId=${pedido.id}&hasta=2000-01-01`)).json.meta.total, 0);
  });

  test('pagina y limite reparten los resultados', async () => {
    const pedido = await nuevoPedido();
    for (let i = 0; i < 3; i += 1) await registrar(cuerpoIngreso(pedido.id, { lineas: [{ productoId: A.id, cantidadRecibida: 1 }] }));
    const r = await pedir('GET', `/ingresos?pedidoId=${pedido.id}&limite=2&pagina=2`);
    assert.equal(r.json.data.length, 1);
    assert.equal(r.json.meta.totalPaginas, 2);
  });

  test('parámetros inválidos responden 400 y se informan todos a la vez', async () => {
    const r = await pedir('GET', '/ingresos?estado=raro&pedidoId=x&proveedorId=0&desde=2026-02-31&hasta=hoy&pagina=0&limite=101');
    esError(r, 400, 'VALIDACION');
    assert.deepEqual(camposConError(r), ['pedidoId', 'proveedorId', 'estado', 'desde', 'hasta', 'pagina', 'limite']);
    esError(await pedir('GET', '/ingresos?desde=2026-11-10&hasta=2026-11-01'), 400, 'VALIDACION');
  });

  test('GET /:id trae el documento con líneas; 404 si no existe y 400 si el id no es válido', async () => {
    const pedido = await nuevoPedido();
    const ingreso = await registrar(cuerpoIngreso(pedido.id));
    const r = await pedir('GET', `/ingresos/${ingreso.id}`, { sesion: 'empleado' });
    assert.equal(r.status, 200);
    assert.equal(r.json.data.numero, ingreso.numero);
    assert.equal(r.json.data.lineas.length, 1);
    esError(await pedir('GET', '/ingresos/99999999'), 404, 'NO_ENCONTRADO');
    const malId = await pedir('GET', '/ingresos/abc');
    esError(malId, 400, 'VALIDACION');
    assert.deepEqual(camposConError(malId), ['id']);
  });
});

// ---------- Anular ----------

describe('POST /api/ingresos/:id/anular', () => {
  test('anula: baja el stock, deja un movimiento de SALIDA y marca quién, cuándo y por qué', async () => {
    const pedido = await nuevoPedido();
    const ingreso = await registrar(cuerpoIngreso(pedido.id));
    const stockConIngreso = await stockDe(A.id);

    const r = await pedir('POST', `/ingresos/${ingreso.id}/anular`, { cuerpo: { motivo: '  Se registró en el pedido equivocado  ' } });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.equal(r.json.data.estado, 'anulado');
    assert.equal(r.json.data.anulacion.motivo, 'Se registró en el pedido equivocado');
    assert.equal(r.json.data.anulacion.por.id, 1);
    assert.ok(r.json.data.anulacion.en);

    assert.equal(await stockDe(A.id), stockConIngreso - 12);
    assert.deepEqual((await movimientos(A.id, 'SALIDA')).at(-1), { cantidad: 12, referencia: ingreso.numero });
  });

  test('el pedido se recalcula: sin ingresos vuelve a enviado y lo anulado ya no cuenta como recibido', async () => {
    const pedido = await nuevoPedido();
    const ingreso = await registrar(cuerpoIngreso(pedido.id));
    assert.equal(await estadoPedido(pedido.id), 'recibido_parcial');

    await pedir('POST', `/ingresos/${ingreso.id}/anular`, { cuerpo: { motivo: 'Error de digitación' } });
    assert.equal(await estadoPedido(pedido.id), 'enviado');
    assert.equal((await obtenerPedido(pedido.id)).lineas[0].cantidadRecibida, 0);
  });

  test('anular uno de varios deja el pedido recibido_parcial; un pedido ya recibido se reabre', async () => {
    const pedido = await nuevoPedido('enviado', [{ productoId: A.id, cantidad: 10 }]);
    const primero = await registrar(cuerpoIngreso(pedido.id, { lineas: [{ productoId: A.id, cantidadRecibida: 6 }] }));
    await registrar(cuerpoIngreso(pedido.id, { lineas: [{ productoId: A.id, cantidadRecibida: 4 }] }));
    assert.equal(await estadoPedido(pedido.id), 'recibido');

    await pedir('POST', `/ingresos/${primero.id}/anular`, { cuerpo: { motivo: 'Error de digitación' } });
    assert.equal(await estadoPedido(pedido.id), 'recibido_parcial');
  });

  test('un pedido cerrado con lo recibido se reabre al anular su ingreso', async () => {
    const pedido = await nuevoPedido();
    const ingreso = await registrar(cuerpoIngreso(pedido.id));
    await pool.query("UPDATE pedidos SET estado = 'recibido' WHERE id = $1", [pedido.id]); // cerrado con pendiente
    await pedir('POST', `/ingresos/${ingreso.id}/anular`, { cuerpo: { motivo: 'Error de digitación' } });
    assert.equal(await estadoPedido(pedido.id), 'enviado');
  });

  test('si ya se vendieron unidades y el stock no alcanza: 409 STOCK_INSUFICIENTE con detalle y no cambia nada', async () => {
    const pedido = await nuevoPedido();
    const ingreso = await registrar(cuerpoIngreso(pedido.id));
    await pool.query('UPDATE productos SET stock = 5 WHERE id = $1', [A.id]); // "se vendieron" casi todas

    const r = await pedir('POST', `/ingresos/${ingreso.id}/anular`, { cuerpo: { motivo: 'Se registró en el pedido equivocado' } });
    esError(r, 409, 'STOCK_INSUFICIENTE');
    assert.deepEqual(
      { productoId: r.json.error.detalles[0].productoId, disponible: r.json.error.detalles[0].disponible, solicitado: r.json.error.detalles[0].solicitado },
      { productoId: A.id, disponible: 5, solicitado: 12 }
    );
    assert.equal(await stockDe(A.id), 5);
    assert.equal((await pedir('GET', `/ingresos/${ingreso.id}`)).json.data.estado, 'registrado');
    assert.equal(await estadoPedido(pedido.id), 'recibido_parcial');
  });

  test('un ingreso ya anulado no se anula de nuevo (409)', async () => {
    const pedido = await nuevoPedido();
    const ingreso = await registrar(cuerpoIngreso(pedido.id));
    await pedir('POST', `/ingresos/${ingreso.id}/anular`, { cuerpo: { motivo: 'Error de digitación' } });
    esError(await pedir('POST', `/ingresos/${ingreso.id}/anular`, { cuerpo: { motivo: 'Otra vez' } }), 409, 'TRANSICION_INVALIDA');
  });

  test('el motivo es obligatorio, de 5 a 255 caracteres', async () => {
    const pedido = await nuevoPedido();
    const ingreso = await registrar(cuerpoIngreso(pedido.id));
    for (const cuerpo of [{}, { motivo: '' }, { motivo: 'abcd' }, { motivo: 'x'.repeat(256) }, { motivo: 12345 }]) {
      const r = await pedir('POST', `/ingresos/${ingreso.id}/anular`, { cuerpo });
      esError(r, 400, 'VALIDACION');
      assert.deepEqual(camposConError(r), ['motivo']);
    }
    assert.equal((await pedir('GET', `/ingresos/${ingreso.id}`)).json.data.estado, 'registrado');
  });

  test('un ingreso que no existe responde 404 y un id inválido, 400', async () => {
    esError(await pedir('POST', '/ingresos/99999999/anular', { cuerpo: { motivo: 'Se equivocó' } }), 404, 'NO_ENCONTRADO');
    esError(await pedir('POST', '/ingresos/abc/anular', { cuerpo: { motivo: 'Se equivocó' } }), 400, 'VALIDACION');
  });
});

// ---------- Actividad ----------

describe('actividad del Dashboard', () => {
  test('registrar y anular un ingreso quedan registrados', async () => {
    const pedido = await nuevoPedido();
    const ingreso = await registrar(cuerpoIngreso(pedido.id));
    await pedir('POST', `/ingresos/${ingreso.id}/anular`, { cuerpo: { motivo: 'Error de digitación' } });

    const tipos = (await pool.query("SELECT DISTINCT tipo FROM actividad WHERE id > $1 AND tipo LIKE 'ingreso_%'", [actividadBase]))
      .rows.map((fila) => fila.tipo);
    assert.ok(tipos.includes('ingreso_registrado'));
    assert.ok(tipos.includes('ingreso_anulado'));
  });
});
