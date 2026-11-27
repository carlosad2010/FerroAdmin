// Pruebas de pedidos (T50, CONTRATO_API.md §5.12 y §6.1).
// Llaman a las rutas reales por HTTP con un Administrador (el usuario 1) y un Empleado de prueba.
// El correo real queda apagado: SMTP apunta a un puerto cerrado, así que enviar un pedido por HTTP
// deja el correo como fallido (correoEnviado: false) sin mandar nada a nadie. El envío exitoso y el
// contenido del correo se prueban llamando al servicio con un envío falso.
//
// Cómo ejecutarlas, desde backend/:   npm test
// Requisitos: backend/.env con DATABASE_URL, el usuario 1 como administrador y al menos 2 productos activos.
// Crean un proveedor "T50 prueba" con sus pedidos y lo borran todo al terminar.

import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import cookieParser from 'cookie-parser';
import jwt from 'jsonwebtoken';

process.env.JWT_SECRET ||= 'secreto-solo-para-pruebas';
// Sin correo real: el servidor de correo "no responde".
process.env.SMTP_HOST = '127.0.0.1';
process.env.SMTP_PORT = '1';

// Se importan después de cambiar el entorno, porque correo.js lee SMTP_* al cargarse.
const { pool } = await import('../config/db.js');
const { default: pedidosRoutes } = await import('../routes/pedidos.js');
const servicio = await import('../services/pedidos.js');
const { enviarPedidoProveedor } = await import('../services/correo.js');

const PREFIJO = 'T50 prueba';
const CAMPOS_PEDIDO = [
  'id', 'numero', 'proveedor', 'estado', 'notas', 'lineas', 'correoEnviado',
  'creadoPor', 'enviadoEn', 'creadoEn', 'actualizadoEn',
];

let servidor;
let base;
let cookieAdmin;
let cookieEmpleado;
let empleadoId;
let proveedorId;
let p1;
let p2;
let actividadBase;

const cuerpoPedido = (extra = {}) => ({
  proveedorId,
  notas: 'Entregar en la mañana',
  items: [{ productoId: p1.id, cantidad: 20 }, { productoId: p2.id, cantidad: 5 }],
  ...extra,
});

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

async function crear(cuerpo = cuerpoPedido(), sesion = 'admin') {
  const r = await pedir('POST', '/pedidos', { cuerpo, sesion });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  return r.json.data;
}

// Ejecuta `trabajo` sin que el error de correo (intencional) ensucie la salida de las pruebas.
async function sinRuidoDeCorreo(trabajo) {
  const original = console.error;
  console.error = () => {};
  try {
    return await trabajo();
  } finally {
    console.error = original;
  }
}

// Un ingreso de mercancía sobre un pedido (lo que hará T65), para probar lo recibido y pendiente.
async function registrarIngreso(pedidoId, productoId, cantidadRecibida, estado = 'registrado') {
  const ingreso = await pool.query(
    'INSERT INTO ingresos (pedido_id, proveedor_id, usuario_id, estado) VALUES ($1, $2, 1, $3) RETURNING id',
    [pedidoId, proveedorId, estado]
  );
  await pool.query(
    `INSERT INTO ingresos_detalle (ingreso_id, producto_id, nombre, cantidad_pedida, pendiente_antes, cantidad_recibida)
     VALUES ($1, $2, 'producto de prueba', 20, 20, $3)`,
    [ingreso.rows[0].id, productoId, cantidadRecibida]
  );
}

before(async () => {
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api/pedidos', pedidosRoutes);
  await new Promise((listo) => {
    servidor = app.listen(0, listo);
  });
  base = `http://localhost:${servidor.address().port}/api`;
  cookieAdmin = `ferro_token=${jwt.sign({ sub: 1 }, process.env.JWT_SECRET, { expiresIn: '5m' })}`;

  actividadBase = (await pool.query('SELECT COALESCE(max(id), 0)::int AS m FROM actividad')).rows[0].m;

  const empleado = await pool.query(
    `INSERT INTO usuarios (nombre, email, password_hash, rol, es_empleado, activo)
     VALUES ($1, $2, 'hash-de-prueba', 'empleado', true, true) RETURNING id`,
    [`${PREFIJO} empleado`, `t50.empleado.${Date.now()}@ejemplo.com`]
  );
  empleadoId = empleado.rows[0].id;
  cookieEmpleado = `ferro_token=${jwt.sign({ sub: empleadoId }, process.env.JWT_SECRET, { expiresIn: '5m' })}`;

  const proveedor = await pool.query(
    `INSERT INTO proveedores (tipo_persona, tipo_documento, numero_documento, razon_social, correo)
     VALUES ('empresa', 'CE', $1, $2, 'ventas@t50.co') RETURNING id`,
    [`9${String(Date.now()).slice(-9)}`, `${PREFIJO} Distribuidora`]
  );
  proveedorId = proveedor.rows[0].id;

  [p1, p2] = (await pool.query('SELECT id, nombre FROM productos WHERE activo ORDER BY id LIMIT 2')).rows;
});

after(async () => {
  await pool.query('DELETE FROM ingresos WHERE pedido_id IN (SELECT id FROM pedidos WHERE proveedor_id = $1)', [proveedorId]);
  await pool.query('DELETE FROM pedidos WHERE proveedor_id = $1', [proveedorId]);
  await pool.query("DELETE FROM actividad WHERE id > $1 AND tipo LIKE 'pedido_%'", [actividadBase]);
  await pool.query('DELETE FROM proveedores WHERE id = $1', [proveedorId]);
  await pool.query('DELETE FROM usuarios WHERE id = $1', [empleadoId]);
  await new Promise((listo) => servidor.close(listo));
  await pool.end();
});

// ---------- Permisos ----------

describe('permisos de /api/pedidos', () => {
  test('sin sesión responde 401', async () => {
    esError(await pedir('GET', '/pedidos', { sesion: null }), 401, 'NO_AUTENTICADO');
  });

  test('el empleado puede ver, crear y editar borradores', async () => {
    assert.equal((await pedir('GET', '/pedidos', { sesion: 'empleado' })).status, 200);
    const pedido = await crear(cuerpoPedido(), 'empleado');
    assert.equal(pedido.creadoPor.id, empleadoId);
    const editado = await pedir('PUT', `/pedidos/${pedido.id}`, { cuerpo: cuerpoPedido({ notas: 'Cambio' }), sesion: 'empleado' });
    assert.equal(editado.status, 200);
  });

  test('el empleado no puede enviar, cancelar ni cerrar (403)', async () => {
    const pedido = await crear();
    for (const accion of ['enviar', 'cancelar', 'cerrar']) {
      esError(await pedir('POST', `/pedidos/${pedido.id}/${accion}`, { sesion: 'empleado' }), 403, 'SIN_PERMISO');
    }
    assert.equal((await pedir('GET', `/pedidos/${pedido.id}`)).json.data.estado, 'borrador');
  });
});

// ---------- Crear ----------

describe('POST /api/pedidos', () => {
  test('crea un borrador P-: forma del contrato, proveedor, líneas y sin correo', async () => {
    const pedido = await crear();
    assert.deepEqual(Object.keys(pedido), CAMPOS_PEDIDO);
    assert.equal(pedido.estado, 'borrador');
    assert.match(pedido.numero, /^P-\d{6}$/);
    assert.deepEqual(pedido.proveedor, { id: proveedorId, nombre: `${PREFIJO} Distribuidora`, correo: 'ventas@t50.co' });
    assert.equal(pedido.correoEnviado, null);
    assert.equal(pedido.enviadoEn, null);
    assert.equal(pedido.creadoPor.id, 1);
    assert.deepEqual(pedido.lineas[0], {
      productoId: p1.id, nombre: p1.nombre, cantidad: 20, cantidadRecibida: 0, pendiente: 20,
    });
  });

  test('las notas se recortan y las vacías quedan en null', async () => {
    assert.equal((await crear(cuerpoPedido({ notas: '  con espacios  ' }))).notas, 'con espacios');
    assert.equal((await crear(cuerpoPedido({ notas: '   ' }))).notas, null);
    assert.equal((await crear(cuerpoPedido({ notas: undefined }))).notas, null);
  });

  test('un pedido nuevo no cambia el stock', async () => {
    const antes = (await pool.query('SELECT stock FROM productos WHERE id = $1', [p1.id])).rows[0].stock;
    await crear();
    assert.equal((await pool.query('SELECT stock FROM productos WHERE id = $1', [p1.id])).rows[0].stock, antes);
  });

  test('cuerpo vacío: informa proveedorId e items a la vez', async () => {
    const r = await pedir('POST', '/pedidos', { cuerpo: {} });
    esError(r, 400, 'VALIDACION');
    assert.deepEqual(camposConError(r), ['proveedorId', 'items']);
  });

  test('los errores de cada línea dicen cuál es: items[i].campo', async () => {
    const r = await pedir('POST', '/pedidos', {
      cuerpo: cuerpoPedido({ items: [{ productoId: p1.id, cantidad: 0 }, { productoId: 'x', cantidad: 2 }, { productoId: p2.id, cantidad: 1.5 }, 7] }),
    });
    esError(r, 400, 'VALIDACION');
    assert.deepEqual(camposConError(r), ['items[0].cantidad', 'items[1].productoId', 'items[2].cantidad', 'items[3]']);
  });

  test('un producto repetido se rechaza en la segunda línea', async () => {
    const r = await pedir('POST', '/pedidos', {
      cuerpo: cuerpoPedido({ items: [{ productoId: p1.id, cantidad: 1 }, { productoId: p1.id, cantidad: 2 }] }),
    });
    esError(r, 400, 'VALIDACION');
    assert.deepEqual(camposConError(r), ['items[1].productoId']);
  });

  test('límites: proveedorId como texto, notas muy largas y más de 100 líneas', async () => {
    assert.deepEqual(camposConError(await pedir('POST', '/pedidos', { cuerpo: cuerpoPedido({ proveedorId: '3' }) })), ['proveedorId']);
    assert.deepEqual(camposConError(await pedir('POST', '/pedidos', { cuerpo: cuerpoPedido({ notas: 'x'.repeat(501) }) })), ['notas']);
    const muchas = Array.from({ length: 101 }, (_, i) => ({ productoId: i + 1, cantidad: 1 }));
    assert.deepEqual(camposConError(await pedir('POST', '/pedidos', { cuerpo: cuerpoPedido({ items: muchas }) })), ['items']);
  });

  test('un proveedor o producto que no existe responde 404', async () => {
    esError(await pedir('POST', '/pedidos', { cuerpo: cuerpoPedido({ proveedorId: 99999999 }) }), 404, 'NO_ENCONTRADO');
    esError(await pedir('POST', '/pedidos', { cuerpo: cuerpoPedido({ items: [{ productoId: 99999999, cantidad: 1 }] }) }), 404, 'NO_ENCONTRADO');
  });

  test('un proveedor inactivo se rechaza (400) y no se guarda nada', async () => {
    await pool.query('UPDATE proveedores SET activo = false WHERE id = $1', [proveedorId]);
    try {
      const antes = (await pool.query('SELECT count(*)::int n FROM pedidos')).rows[0].n;
      const r = await pedir('POST', '/pedidos', { cuerpo: cuerpoPedido() });
      esError(r, 400, 'VALIDACION');
      assert.deepEqual(camposConError(r), ['proveedorId']);
      assert.equal((await pool.query('SELECT count(*)::int n FROM pedidos')).rows[0].n, antes);
    } finally {
      await pool.query('UPDATE proveedores SET activo = true WHERE id = $1', [proveedorId]);
    }
  });

  test('si una línea falla no se guarda nada (transacción)', async () => {
    const antes = (await pool.query('SELECT count(*)::int n FROM pedidos')).rows[0].n;
    await pedir('POST', '/pedidos', { cuerpo: cuerpoPedido({ items: [{ productoId: p1.id, cantidad: 1 }, { productoId: 99999999, cantidad: 1 }] }) });
    assert.equal((await pool.query('SELECT count(*)::int n FROM pedidos')).rows[0].n, antes);
  });
});

// ---------- Leer ----------

describe('GET /api/pedidos', () => {
  test('la lista trae data y meta, con los más nuevos primero y sus líneas', async () => {
    const primero = await crear();
    const segundo = await crear();
    const r = await pedir('GET', `/pedidos?proveedorId=${proveedorId}&limite=2`);
    assert.equal(r.status, 200);
    assert.deepEqual(Object.keys(r.json.meta), ['total', 'pagina', 'limite', 'totalPaginas']);
    assert.deepEqual(r.json.data.map((p) => p.id), [segundo.id, primero.id]);
    assert.equal(r.json.data[0].lineas.length, 2);
  });

  test('los filtros estado, proveedorId, buscar y desde/hasta funcionan', async () => {
    const pedido = await crear();
    const hoy = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Bogota' });

    assert.ok((await pedir('GET', `/pedidos?estado=borrador&proveedorId=${proveedorId}`)).json.data.some((p) => p.id === pedido.id));
    assert.equal((await pedir('GET', `/pedidos?estado=cancelado&proveedorId=${proveedorId}`)).json.meta.total, 0);
    assert.equal((await pedir('GET', `/pedidos?buscar=${pedido.numero}`)).json.data[0].id, pedido.id);
    assert.equal((await pedir('GET', '/pedidos?buscar=%25')).json.meta.total, 0);
    assert.ok((await pedir('GET', `/pedidos?desde=${hoy}&hasta=${hoy}&proveedorId=${proveedorId}`)).json.meta.total > 0);
    assert.equal((await pedir('GET', `/pedidos?hasta=2000-01-01&proveedorId=${proveedorId}`)).json.meta.total, 0);
  });

  test('pagina y limite reparten los resultados', async () => {
    await crear();
    await crear();
    const r = await pedir('GET', `/pedidos?proveedorId=${proveedorId}&limite=1&pagina=2`);
    assert.equal(r.json.data.length, 1);
    assert.equal(r.json.meta.pagina, 2);
    assert.ok(r.json.meta.totalPaginas >= 2);
  });

  test('parámetros inválidos responden 400 y se informan todos a la vez', async () => {
    const r = await pedir('GET', '/pedidos?estado=raro&proveedorId=x&desde=2026-02-31&hasta=hoy&pagina=0&limite=101');
    esError(r, 400, 'VALIDACION');
    assert.deepEqual(camposConError(r), ['estado', 'proveedorId', 'desde', 'hasta', 'pagina', 'limite']);
    esError(await pedir('GET', '/pedidos?desde=2026-11-10&hasta=2026-11-01'), 400, 'VALIDACION');
  });

  test('GET /:id trae el pedido; 404 si no existe y 400 si el id no es válido', async () => {
    const pedido = await crear();
    const r = await pedir('GET', `/pedidos/${pedido.id}`);
    assert.equal(r.status, 200);
    assert.equal(r.json.data.numero, pedido.numero);
    esError(await pedir('GET', '/pedidos/99999999'), 404, 'NO_ENCONTRADO');
    const malId = await pedir('GET', '/pedidos/abc');
    esError(malId, 400, 'VALIDACION');
    assert.deepEqual(camposConError(malId), ['id']);
  });

  test('lo recibido se calcula con los ingresos registrados; los anulados no cuentan', async () => {
    const pedido = await crear();
    await registrarIngreso(pedido.id, p1.id, 12);
    await registrarIngreso(pedido.id, p1.id, 3, 'anulado');
    const linea = (await pedir('GET', `/pedidos/${pedido.id}`)).json.data.lineas.find((l) => l.productoId === p1.id);
    assert.equal(linea.cantidadRecibida, 12);
    assert.equal(linea.pendiente, 8);
  });
});

// ---------- Editar ----------

describe('PUT /api/pedidos/:id', () => {
  test('reemplaza proveedor, notas y líneas de un borrador', async () => {
    const pedido = await crear();
    const r = await pedir('PUT', `/pedidos/${pedido.id}`, {
      cuerpo: cuerpoPedido({ notas: 'Nuevas', items: [{ productoId: p2.id, cantidad: 9 }] }),
    });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.equal(r.json.data.notas, 'Nuevas');
    assert.equal(r.json.data.lineas.length, 1);
    assert.equal(r.json.data.lineas[0].cantidad, 9);
    assert.equal(r.json.data.numero, pedido.numero);
  });

  test('un cuerpo inválido da 400; un pedido que no existe, 404', async () => {
    const pedido = await crear();
    esError(await pedir('PUT', `/pedidos/${pedido.id}`, { cuerpo: { proveedorId, items: [] } }), 400, 'VALIDACION');
    esError(await pedir('PUT', '/pedidos/99999999', { cuerpo: cuerpoPedido() }), 404, 'NO_ENCONTRADO');
  });

  test('solo un borrador se edita: en otro estado, 409 TRANSICION_INVALIDA', async () => {
    const pedido = await crear();
    await sinRuidoDeCorreo(() => pedir('POST', `/pedidos/${pedido.id}/enviar`));
    esError(await pedir('PUT', `/pedidos/${pedido.id}`, { cuerpo: cuerpoPedido() }), 409, 'TRANSICION_INVALIDA');
  });
});

// ---------- Enviar ----------

describe('enviar un pedido', () => {
  test('por HTTP con el servidor de correo caído: queda enviado con correoEnviado false, y se puede reenviar', async () => {
    const pedido = await crear();
    const r = await sinRuidoDeCorreo(() => pedir('POST', `/pedidos/${pedido.id}/enviar`));
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.equal(r.json.data.estado, 'enviado');
    assert.equal(r.json.data.correoEnviado, false);
    assert.ok(r.json.data.enviadoEn);

    const otra = await sinRuidoDeCorreo(() => pedir('POST', `/pedidos/${pedido.id}/enviar`));
    assert.equal(otra.status, 200);
    assert.equal(otra.json.data.enviadoEn, r.json.data.enviadoEn, 'reenviar no cambia la fecha de envío');
  });

  test('con el correo funcionando: correoEnviado pasa a true y el segundo envío es 409', async () => {
    const pedido = await crear();
    const enviados = [];
    const falso = async ({ pedido: p }) => { enviados.push(p); };
    const enviado = await servicio.enviarPedido(pedido.id, { usuarioId: 1 }, { enviarCorreoPedido: falso });
    assert.equal(enviado.estado, 'enviado');
    assert.equal(enviado.correoEnviado, true);
    assert.equal(enviados.length, 1);
    assert.equal(enviados[0].numero, pedido.numero);

    await assert.rejects(
      () => servicio.enviarPedido(pedido.id, { usuarioId: 1 }, { enviarCorreoPedido: falso }),
      (error) => error.status === 409 && error.codigo === 'TRANSICION_INVALIDA'
    );
    assert.equal(enviados.length, 1, 'no se manda un segundo correo');
  });

  test('un correo que falla y luego se reenvía bien termina en true', async () => {
    const pedido = await crear();
    const roto = await sinRuidoDeCorreo(() => servicio.enviarPedido(pedido.id, { usuarioId: 1 }, {
      enviarCorreoPedido: async () => { throw new Error('SMTP caído'); },
    }));
    assert.equal(roto.correoEnviado, false);
    const reenviado = await servicio.enviarPedido(pedido.id, { usuarioId: 1 }, { enviarCorreoPedido: async () => {} });
    assert.equal(reenviado.correoEnviado, true);
  });

  test('un proveedor inactivo no puede recibir el envío: 400 y sigue en borrador', async () => {
    const pedido = await crear();
    await pool.query('UPDATE proveedores SET activo = false WHERE id = $1', [proveedorId]);
    try {
      const r = await pedir('POST', `/pedidos/${pedido.id}/enviar`);
      esError(r, 400, 'VALIDACION');
      assert.deepEqual(camposConError(r), ['proveedorId']);
    } finally {
      await pool.query('UPDATE proveedores SET activo = true WHERE id = $1', [proveedorId]);
    }
    assert.equal((await pedir('GET', `/pedidos/${pedido.id}`)).json.data.estado, 'borrador');
  });

  test('un pedido cancelado, uno que no existe o un id inválido no se pueden enviar', async () => {
    const pedido = await crear();
    await pedir('POST', `/pedidos/${pedido.id}/cancelar`);
    esError(await pedir('POST', `/pedidos/${pedido.id}/enviar`), 409, 'TRANSICION_INVALIDA');
    esError(await pedir('POST', '/pedidos/99999999/enviar'), 404, 'NO_ENCONTRADO');
    esError(await pedir('POST', '/pedidos/abc/enviar'), 400, 'VALIDACION');
  });
});

describe('el correo al proveedor', () => {
  const negocio = { nombre: 'Ferretería El Tornillo', nit: '900123456-8', direccion: 'Calle 1 # 2-3', telefono: '6015550000' };

  async function correoDe(pedido, datosNegocio = negocio) {
    let capturado;
    await enviarPedidoProveedor({ pedido, negocio: datosNegocio }, async (mensaje) => {
      capturado = mensaje;
      return { accepted: [pedido.proveedor.correo], rejected: [] };
    });
    return capturado;
  }

  test('va al correo del proveedor con el número en el asunto, productos, cantidades, notas y datos de la ferretería', async () => {
    const pedido = await crear();
    const correo = await correoDe(pedido);
    assert.equal(correo.para, 'ventas@t50.co');
    assert.ok(correo.asunto.includes(pedido.numero) && correo.asunto.includes('El Tornillo'));
    assert.ok(correo.texto.includes(`${p1.nombre}: 20 unidad(es)`));
    assert.ok(correo.texto.includes(`${p2.nombre}: 5 unidad(es)`));
    assert.ok(correo.texto.includes('Notas: Entregar en la mañana'));
    assert.ok(correo.texto.includes('NIT 900123456-8') && correo.texto.includes('Tel. 6015550000'));
  });

  test('nunca lleva precios de compra', async () => {
    const correo = await correoDe(await crear());
    assert.doesNotMatch(correo.texto + correo.html, /precio|\$|COP/i);
  });

  test('el texto del usuario se escapa en el HTML', async () => {
    const pedido = { ...(await crear()), notas: '<script>alert(1)</script>' };
    assert.ok(!(await correoDe(pedido)).html.includes('<script>'));
  });

  test('sin datos de la ferretería firma como FerroAdmin', async () => {
    const correo = await correoDe(await crear(), { nombre: '', nit: '', direccion: '', telefono: '' });
    assert.ok(correo.asunto.endsWith('FerroAdmin'));
  });

  test('si el servidor de correo rechaza la dirección, es un error (no cuenta como enviado)', async () => {
    const pedido = await crear();
    await assert.rejects(
      () => enviarPedidoProveedor({ pedido }, async () => ({ accepted: [], rejected: ['ventas@t50.co'] })),
      /rechazó/
    );
  });
});

// ---------- Cancelar y cerrar ----------

describe('cancelar y cerrar', () => {
  test('cancela un borrador y un enviado sin ingresos', async () => {
    const borrador = await crear();
    const r = await pedir('POST', `/pedidos/${borrador.id}/cancelar`);
    assert.equal(r.status, 200);
    assert.equal(r.json.data.estado, 'cancelado');

    const enviado = await crear();
    await sinRuidoDeCorreo(() => pedir('POST', `/pedidos/${enviado.id}/enviar`));
    assert.equal((await pedir('POST', `/pedidos/${enviado.id}/cancelar`)).json.data.estado, 'cancelado');
  });

  test('un enviado con un ingreso vigente no se cancela; con el ingreso anulado sí', async () => {
    const pedido = await crear();
    await sinRuidoDeCorreo(() => pedir('POST', `/pedidos/${pedido.id}/enviar`));
    await registrarIngreso(pedido.id, p1.id, 5);
    const r = await pedir('POST', `/pedidos/${pedido.id}/cancelar`);
    esError(r, 409, 'TRANSICION_INVALIDA');
    assert.match(r.json.error.mensaje, /ingresos/);

    await pool.query("UPDATE ingresos SET estado = 'anulado' WHERE pedido_id = $1", [pedido.id]);
    assert.equal((await pedir('POST', `/pedidos/${pedido.id}/cancelar`)).status, 200);
  });

  test('no se cancela dos veces, ni un pedido recibido; ni se cierra uno que no es recibido parcial', async () => {
    const pedido = await crear();
    await pedir('POST', `/pedidos/${pedido.id}/cancelar`);
    esError(await pedir('POST', `/pedidos/${pedido.id}/cancelar`), 409, 'TRANSICION_INVALIDA');
    esError(await pedir('POST', `/pedidos/${pedido.id}/cerrar`), 409, 'TRANSICION_INVALIDA');

    const recibido = await crear();
    await pool.query("UPDATE pedidos SET estado = 'recibido' WHERE id = $1", [recibido.id]);
    esError(await pedir('POST', `/pedidos/${recibido.id}/cancelar`), 409, 'TRANSICION_INVALIDA');

    const borrador = await crear();
    esError(await pedir('POST', `/pedidos/${borrador.id}/cerrar`), 409, 'TRANSICION_INVALIDA');
  });

  test('cierra un recibido parcial: pasa a recibido y descarta lo pendiente', async () => {
    const pedido = await crear();
    await pool.query("UPDATE pedidos SET estado = 'recibido_parcial' WHERE id = $1", [pedido.id]);
    await registrarIngreso(pedido.id, p1.id, 12);
    const antes = (await pedir('GET', `/pedidos/${pedido.id}`)).json.data;
    assert.equal(antes.lineas.find((l) => l.productoId === p1.id).pendiente, 8);

    const r = await pedir('POST', `/pedidos/${pedido.id}/cerrar`);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.equal(r.json.data.estado, 'recibido');
    assert.ok(r.json.data.lineas.every((l) => l.pendiente === 0));
    assert.equal(r.json.data.lineas.find((l) => l.productoId === p1.id).cantidadRecibida, 12);
  });

  test('un pedido que no existe responde 404 y un id inválido, 400', async () => {
    esError(await pedir('POST', '/pedidos/99999999/cancelar'), 404, 'NO_ENCONTRADO');
    esError(await pedir('POST', '/pedidos/99999999/cerrar'), 404, 'NO_ENCONTRADO');
    esError(await pedir('POST', '/pedidos/abc/cancelar'), 400, 'VALIDACION');
  });
});

// ---------- Actividad ----------

describe('actividad del Dashboard', () => {
  test('crear, enviar, cancelar y cerrar quedan registrados', async () => {
    const pedido = await crear();
    await servicio.enviarPedido(pedido.id, { usuarioId: 1 }, { enviarCorreoPedido: async () => {} });
    await pedir('POST', `/pedidos/${pedido.id}/cancelar`);
    const otro = await crear();
    await pool.query("UPDATE pedidos SET estado = 'recibido_parcial' WHERE id = $1", [otro.id]);
    await pedir('POST', `/pedidos/${otro.id}/cerrar`);

    const tipos = (await pool.query("SELECT DISTINCT tipo FROM actividad WHERE id > $1 AND tipo LIKE 'pedido_%'", [actividadBase]))
      .rows.map((fila) => fila.tipo);
    for (const tipo of ['pedido_creado', 'pedido_enviado', 'pedido_cancelado', 'pedido_cerrado']) {
      assert.ok(tipos.includes(tipo), `falta la actividad ${tipo}`);
    }
  });
});
