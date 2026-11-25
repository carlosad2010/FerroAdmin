// Pruebas de ventas (T48, CONTRATO_API.md §5.11 y §6.1).
// Llaman a las rutas reales por HTTP con un Administrador (el usuario 1 del seed)
// y dos Empleados de prueba.
//
// Cómo ejecutarlas, desde backend/:   npm test
// Requisitos: backend/.env con DATABASE_URL y la base cargada con sql/setup.sql y sql/seed.sql.
// Crean productos, descuentos y un cliente cuyo nombre empieza por "T48 prueba",
// registran ventas con ellos y lo borran todo al terminar.

import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import cookieParser from 'cookie-parser';
import jwt from 'jsonwebtoken';
import { pool } from '../config/db.js';
import ventasRoutes from '../routes/ventas.js';

process.env.JWT_SECRET ||= 'secreto-solo-para-pruebas';

const PREFIJO = 'T48 prueba';
const CAMPOS_VENTA = [
  'id', 'numero', 'estado', 'vendedor', 'cliente', 'lineas', 'subtotal', 'descuento', 'base', 'iva',
  'ivaPorTarifa', 'total', 'medioPago', 'recibido', 'cambio', 'referencia', 'creadoEn', 'anulacion', 'negocio',
];

let servidor;
let base;
const cookies = {};
const usuarios = {};
let categoriaId;
let otraCategoriaId;
let clienteId;
let contador = 0;
const numeros = []; // números de las ventas creadas, para borrar su actividad al final

const nombreUnico = (texto) => `${PREFIJO} ${texto} ${Date.now()}-${++contador}`;

const diaColombia = (dias = 0) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(new Date(Date.now() + dias * 864e5));

async function pedir(metodo, ruta, { cuerpo, como = 'admin' } = {}) {
  const headers = { Cookie: cookies[como] };
  if (cuerpo !== undefined) headers['Content-Type'] = 'application/json';
  const r = await fetch(`${base}${ruta}`, {
    method: metodo,
    headers,
    body: cuerpo !== undefined ? JSON.stringify(cuerpo) : undefined,
  });
  const texto = await r.text();
  const json = texto ? JSON.parse(texto) : null;
  if (r.status === 201 && json?.data?.numero) numeros.push(json.data.numero);
  return { status: r.status, json };
}

const vender = (cuerpo, como = 'admin') => pedir('POST', '/ventas', { cuerpo, como });

function esError(r, status, codigo) {
  assert.equal(r.status, status, JSON.stringify(r.json));
  assert.equal(r.json.error.codigo, codigo);
}

const camposConError = (r) => r.json.error.detalles.map((d) => d.campo);

async function crearProducto({ nombre = 'producto', precio = 1000, tarifaIva = 19, stock = 50, activo = true, categoria = categoriaId } = {}) {
  const r = await pool.query(
    `INSERT INTO productos (nombre, categoria_id, precio, tarifa_iva, stock, activo)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING id, nombre`,
    [nombreUnico(nombre), categoria, precio, tarifaIva, stock, activo]
  );
  return r.rows[0];
}

async function crearDescuento({ porcentaje = 10, alcance = 'venta', productoId = null, categoria = null, activo = true, vigenteHasta = null } = {}) {
  const r = await pool.query(
    `INSERT INTO descuentos (nombre, porcentaje, alcance, producto_id, categoria_id, activo, vigente_hasta)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id, nombre`,
    [nombreUnico('descuento'), porcentaje, alcance, productoId, categoria, activo, vigenteHasta]
  );
  return r.rows[0];
}

const stockDe = async (id) => (await pool.query('SELECT stock FROM productos WHERE id = $1', [id])).rows[0].stock;
const contarVentasDe = async (productoId) =>
  (await pool.query('SELECT COUNT(*)::int AS n FROM ventas_detalle WHERE producto_id = $1', [productoId])).rows[0].n;

const crearEmpleado = async (nombre) => {
  const r = await pool.query(
    `INSERT INTO usuarios (nombre, email, password_hash, rol, es_empleado, activo)
     VALUES ($1, $2, 'hash-de-prueba', 'empleado', true, true) RETURNING id`,
    [`${PREFIJO} ${nombre}`, `t48.${nombre}.${Date.now()}@ejemplo.com`]
  );
  return r.rows[0].id;
};

before(async () => {
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api/ventas', ventasRoutes);
  await new Promise((listo) => {
    servidor = app.listen(0, listo);
  });
  base = `http://localhost:${servidor.address().port}/api`;

  usuarios.admin = 1;
  usuarios.ana = await crearEmpleado('ana');
  usuarios.beto = await crearEmpleado('beto');
  for (const [clave, id] of Object.entries(usuarios)) {
    cookies[clave] = `ferro_token=${jwt.sign({ sub: id }, process.env.JWT_SECRET, { expiresIn: '5m' })}`;
  }

  const categorias = await pool.query('SELECT id FROM categorias ORDER BY id LIMIT 2');
  assert.equal(categorias.rows.length, 2, 'Faltan categorías: ejecuta sql/seed.sql');
  [categoriaId, otraCategoriaId] = categorias.rows.map((fila) => fila.id);

  await pool.query(
    "INSERT INTO parametros (clave, valor) VALUES ('descuento_maximo_pct', '10') ON CONFLICT (clave) DO NOTHING"
  );

  const cliente = await pool.query(
    `INSERT INTO clientes (tipo_persona, tipo_documento, numero_documento, digito_verificacion, razon_social)
     VALUES ('empresa', 'NIT', $1, '3', $2) RETURNING id`,
    [String(Date.now()).slice(-9), `${PREFIJO} Distribuidora Andina S.A.S.`]
  );
  clienteId = cliente.rows[0].id;
});

after(async () => {
  const productos = `(SELECT id FROM productos WHERE nombre LIKE $1)`;
  await pool.query(`DELETE FROM ventas WHERE id IN (SELECT venta_id FROM ventas_detalle WHERE producto_id IN ${productos})`, [`${PREFIJO}%`]);
  await pool.query(`DELETE FROM movimientos_inventario WHERE producto_id IN ${productos}`, [`${PREFIJO}%`]);
  await pool.query('DELETE FROM descuentos WHERE nombre LIKE $1', [`${PREFIJO}%`]);
  await pool.query('DELETE FROM productos WHERE nombre LIKE $1', [`${PREFIJO}%`]);
  await pool.query('DELETE FROM clientes WHERE id = $1', [clienteId]);
  for (const numero of numeros) {
    await pool.query('DELETE FROM actividad WHERE descripcion LIKE $1', [`%${numero} %`]);
  }
  await pool.query('DELETE FROM usuarios WHERE id = ANY($1)', [[usuarios.ana, usuarios.beto]]);
  await new Promise((listo) => servidor.close(listo));
  await pool.end();
});

// ---------- Registrar ----------

describe('POST /api/ventas', () => {
  test('el ejemplo del contrato §6.1: totales, cambio, copias, stock, movimientos y actividad', async () => {
    const martillo = await crearProducto({ nombre: 'Martillo', precio: 28500, tarifaIva: 19, stock: 10 });
    const tornillos = await crearProducto({ nombre: 'Tornillos', precio: 4000, tarifaIva: 0, stock: 10 });
    const cinta = await crearProducto({ nombre: 'Cinta', precio: 9000, tarifaIva: 5, stock: 10 });
    const promo = await crearDescuento({ alcance: 'producto', productoId: martillo.id });
    const frecuente = await crearDescuento({ alcance: 'venta' });

    const r = await vender(
      {
        items: [
          { productoId: martillo.id, cantidad: 2, descuentoId: promo.id },
          { productoId: tornillos.id, cantidad: 3 },
          { productoId: cinta.id, cantidad: 1 },
        ],
        descuentoVentaId: frecuente.id,
        clienteId,
        medioPago: 'efectivo',
        recibido: 100000,
        referencia: 'se ignora en efectivo',
      },
      'ana'
    );

    assert.equal(r.status, 201, JSON.stringify(r.json));
    const venta = r.json.data;
    assert.deepEqual(Object.keys(venta), CAMPOS_VENTA);
    assert.match(venta.numero, /^V-\d{6}$/);
    assert.equal(venta.estado, 'registrada');
    assert.equal(venta.vendedor.id, usuarios.ana);
    assert.equal(venta.cliente.id, clienteId);
    assert.equal(venta.cliente.tipoDocumento, 'NIT');
    assert.equal(venta.subtotal, 78000);
    assert.equal(venta.descuento, 7800);
    assert.equal(venta.base, 70200);
    assert.equal(venta.iva, 10152);
    assert.equal(venta.total, 80352);
    assert.equal(venta.recibido, 100000);
    assert.equal(venta.cambio, 19648);
    assert.equal(venta.referencia, null);
    assert.equal(venta.anulacion, null);
    assert.deepEqual(venta.ivaPorTarifa.map((t) => t.tarifa), [19, 5, 0]);
    assert.deepEqual(venta.lineas.map((l) => [l.descuentoNombre, l.base, l.iva, l.total]), [
      [promo.nombre, 51300, 9747, 61047],
      [frecuente.nombre, 10800, 0, 10800],
      [frecuente.nombre, 8100, 405, 8505],
    ]);
    assert.deepEqual(Object.keys(venta.negocio), ['nombre', 'nit', 'direccion', 'telefono', 'mensaje']);

    assert.equal(await stockDe(martillo.id), 8);
    assert.equal(await stockDe(tornillos.id), 7);

    const movimientos = await pool.query(
      'SELECT tipo_movimiento, cantidad, referencia, usuario_id FROM movimientos_inventario WHERE producto_id = $1',
      [martillo.id]
    );
    assert.deepEqual(movimientos.rows, [{ tipo_movimiento: 'SALIDA', cantidad: 2, referencia: venta.numero, usuario_id: usuarios.ana }]);

    const actividad = await pool.query('SELECT tipo FROM actividad WHERE descripcion LIKE $1', [`%${venta.numero} %`]);
    assert.deepEqual(actividad.rows, [{ tipo: 'venta_registrada' }]);
  });

  test('las líneas guardan una copia: editar el producto después no cambia la venta', async () => {
    const producto = await crearProducto({ precio: 5000 });
    const r = await vender({ items: [{ productoId: producto.id, cantidad: 1 }], medioPago: 'tarjeta' });
    await pool.query("UPDATE productos SET precio = 9999, nombre = nombre || ' (editado)' WHERE id = $1", [producto.id]);

    const leida = await pedir('GET', `/ventas/${r.json.data.id}`);
    assert.equal(leida.json.data.lineas[0].precioUnitario, 5000);
    assert.equal(leida.json.data.lineas[0].nombre, producto.nombre);
  });

  test('con tarjeta: recibido y cambio quedan en null y la referencia se guarda', async () => {
    const producto = await crearProducto();
    const r = await vender({ items: [{ productoId: producto.id, cantidad: 1 }], medioPago: 'tarjeta', recibido: 5, referencia: ' APROB-123 ' });
    assert.equal(r.status, 201);
    assert.equal(r.json.data.recibido, null);
    assert.equal(r.json.data.cambio, null);
    assert.equal(r.json.data.referencia, 'APROB-123');
    assert.equal(r.json.data.cliente, null);
  });

  test('efectivo que no alcanza responde 400 en recibido y no guarda nada', async () => {
    const producto = await crearProducto({ precio: 1000, tarifaIva: 0, stock: 5 });
    const r = await vender({ items: [{ productoId: producto.id, cantidad: 2 }], medioPago: 'efectivo', recibido: 1999 });
    esError(r, 400, 'VALIDACION');
    assert.deepEqual(camposConError(r), ['recibido']);
    assert.equal(await stockDe(producto.id), 5);
    assert.equal(await contarVentasDe(producto.id), 0);
  });

  test('stock insuficiente: 409 con un detalle por producto y no se guarda nada', async () => {
    const poco = await crearProducto({ nombre: 'Poco', stock: 2 });
    const nada = await crearProducto({ nombre: 'Nada', stock: 0 });
    const suficiente = await crearProducto({ nombre: 'Suficiente', stock: 10 });

    const r = await vender({
      items: [
        { productoId: poco.id, cantidad: 5 },
        { productoId: nada.id, cantidad: 1 },
        { productoId: suficiente.id, cantidad: 1 },
      ],
      medioPago: 'transferencia',
    });
    esError(r, 409, 'STOCK_INSUFICIENTE');
    assert.deepEqual(r.json.error.detalles, [
      { campo: `items.${poco.id}`, productoId: poco.id, nombre: poco.nombre, disponible: 2, solicitado: 5, mensaje: 'Solo hay 2 unidades' },
      { campo: `items.${nada.id}`, productoId: nada.id, nombre: nada.nombre, disponible: 0, solicitado: 1, mensaje: 'No hay unidades' },
    ]);
    assert.equal(await stockDe(suficiente.id), 10);
    assert.equal(await contarVentasDe(suficiente.id), 0);
  });

  test('5 ventas simultáneas de la última unidad con stock 3: pasan 3 y el stock queda en 0', async () => {
    const producto = await crearProducto({ stock: 3 });
    const respuestas = await Promise.all(
      Array.from({ length: 5 }, () => vender({ items: [{ productoId: producto.id, cantidad: 1 }], medioPago: 'tarjeta' }))
    );
    assert.equal(respuestas.filter((r) => r.status === 201).length, 3);
    assert.equal(respuestas.filter((r) => r.status === 409).length, 2);
    assert.equal(await stockDe(producto.id), 0);
  });

  test('producto inexistente o cliente inexistente: 404; producto inactivo: 400', async () => {
    const producto = await crearProducto();
    esError(await vender({ items: [{ productoId: 2147483647, cantidad: 1 }], medioPago: 'tarjeta' }), 404, 'NO_ENCONTRADO');
    esError(await vender({ items: [{ productoId: producto.id, cantidad: 1 }], clienteId: 2147483647, medioPago: 'tarjeta' }), 404, 'NO_ENCONTRADO');

    const inactivo = await crearProducto({ activo: false });
    const r = await vender({ items: [{ productoId: inactivo.id, cantidad: 1 }], medioPago: 'tarjeta' });
    esError(r, 400, 'VALIDACION');
    assert.deepEqual(camposConError(r), ['items[0].productoId']);
  });

  const invalidas = [
    ['sin productos', { items: [] }, ['items']],
    ['cantidad 0', { items: [{ productoId: 1, cantidad: 0 }] }, ['items[0].cantidad']],
    ['producto repetido', { items: [{ productoId: 1, cantidad: 1 }, { productoId: 1, cantidad: 2 }] }, ['items[1].productoId']],
    ['medio de pago desconocido', { medioPago: 'cheque' }, ['medioPago']],
    ['efectivo sin recibido', { medioPago: 'efectivo' }, ['recibido']],
    ['referencia de más de 60 caracteres', { referencia: 'x'.repeat(61) }, ['referencia']],
    ['descuento creado y libre en la misma línea', { items: [{ productoId: 1, cantidad: 1, descuentoId: 1, descuentoLibrePct: 5 }] }, ['items[0].descuentoLibrePct']],
  ];
  for (const [caso, cambio, campos] of invalidas) {
    test(`${caso} responde 400`, async () => {
      const r = await vender({ items: [{ productoId: 1, cantidad: 1 }], medioPago: 'tarjeta', ...cambio });
      esError(r, 400, 'VALIDACION');
      assert.deepEqual(camposConError(r), campos);
    });
  }
});

// ---------- Descuentos en la venta ----------

describe('descuentos en la venta', () => {
  test('un empleado que envía un descuento libre recibe 403', async () => {
    const producto = await crearProducto();
    esError(await vender({ items: [{ productoId: producto.id, cantidad: 1, descuentoLibrePct: 5 }], medioPago: 'tarjeta' }, 'ana'), 403, 'SIN_PERMISO');
    esError(await vender({ items: [{ productoId: producto.id, cantidad: 1 }], descuentoVentaLibrePct: 5, medioPago: 'tarjeta' }, 'ana'), 403, 'SIN_PERMISO');
  });

  test('el administrador puede escribir un descuento libre hasta el tope', async () => {
    const producto = await crearProducto({ precio: 10000, tarifaIva: 0 });
    const r = await vender({ items: [{ productoId: producto.id, cantidad: 1, descuentoLibrePct: 7.5 }], medioPago: 'tarjeta' });
    assert.equal(r.status, 201);
    assert.equal(r.json.data.lineas[0].descuentoId, null);
    assert.equal(r.json.data.lineas[0].descuentoNombre, 'Descuento libre');
    assert.equal(r.json.data.total, 9250);

    const encima = await vender({ items: [{ productoId: producto.id, cantidad: 1 }], descuentoVentaLibrePct: 10.5, medioPago: 'tarjeta' });
    esError(encima, 400, 'VALIDACION');
    assert.deepEqual(camposConError(encima), ['descuentoVentaLibrePct']);
  });

  test('descuentos que no se pueden usar responden 400 y no se guarda nada', async () => {
    const producto = await crearProducto({ stock: 5 });
    const casos = [
      await crearDescuento({ activo: false }), // inactivo
      await crearDescuento({ vigenteHasta: diaColombia(-1) }), // vencido
      await crearDescuento({ alcance: 'categoria', categoria: otraCategoriaId }), // no aplica
      await crearDescuento({ porcentaje: 15 }), // encima del tope (10)
      { id: 2147483647 }, // no existe
    ];
    for (const descuento of casos) {
      const r = await vender({ items: [{ productoId: producto.id, cantidad: 1, descuentoId: descuento.id }], medioPago: 'tarjeta' });
      esError(r, 400, 'VALIDACION');
      assert.deepEqual(camposConError(r), ['items[0].descuentoId']);
    }
    assert.equal(await stockDe(producto.id), 5);
  });

  test('un descuento de categoría aplica a los productos de esa categoría', async () => {
    const producto = await crearProducto({ precio: 2000, tarifaIva: 0 });
    const deCategoria = await crearDescuento({ alcance: 'categoria', categoria: categoriaId, porcentaje: 5 });
    const r = await vender({ items: [{ productoId: producto.id, cantidad: 1, descuentoId: deCategoria.id }], medioPago: 'tarjeta' });
    assert.equal(r.status, 201);
    assert.equal(r.json.data.total, 1900);
  });

  test('descuentoVentaId debe ser de alcance venta', async () => {
    const producto = await crearProducto();
    const deProducto = await crearDescuento({ alcance: 'producto', productoId: producto.id });
    const r = await vender({ items: [{ productoId: producto.id, cantidad: 1 }], descuentoVentaId: deProducto.id, medioPago: 'tarjeta' });
    esError(r, 400, 'VALIDACION');
    assert.deepEqual(camposConError(r), ['descuentoVentaId']);
  });
});

// ---------- Historial y comprobante ----------

describe('GET /api/ventas y /api/ventas/:id', () => {
  let ventaAna;
  let ventaBeto;

  before(async () => {
    const producto = await crearProducto({ stock: 20 });
    ventaAna = (await vender({ items: [{ productoId: producto.id, cantidad: 1 }], medioPago: 'tarjeta' }, 'ana')).json.data;
    ventaBeto = (await vender({ items: [{ productoId: producto.id, cantidad: 2 }], medioPago: 'tarjeta' }, 'beto')).json.data;
  });

  test('el empleado solo ve sus ventas, aunque pida las de otro vendedor', async () => {
    const r = await pedir('GET', `/ventas?vendedorId=${usuarios.beto}&limite=100`, { como: 'ana' });
    assert.equal(r.status, 200);
    assert.ok(r.json.data.length > 0);
    assert.ok(r.json.data.every((v) => v.vendedor.id === usuarios.ana));
    assert.ok(r.json.data.every((v) => !('lineas' in v) && !('negocio' in v)));
  });

  test('el administrador ve todas y puede filtrar por vendedor', async () => {
    const r = await pedir('GET', `/ventas?vendedorId=${usuarios.beto}&limite=100`);
    assert.ok(r.json.data.some((v) => v.id === ventaBeto.id));
    assert.ok(r.json.data.every((v) => v.vendedor.id === usuarios.beto));
  });

  test('filtros por número, estado y fechas; la más reciente primero', async () => {
    const porNumero = await pedir('GET', `/ventas?buscar=${ventaBeto.numero}`);
    assert.deepEqual(porNumero.json.data.map((v) => v.numero), [ventaBeto.numero]);

    const hoy = await pedir('GET', `/ventas?desde=${diaColombia(0)}&hasta=${diaColombia(0)}&estado=registrada&limite=100`);
    const ids = hoy.json.data.map((v) => v.id);
    assert.ok(ids.indexOf(ventaBeto.id) < ids.indexOf(ventaAna.id));

    const manana = await pedir('GET', `/ventas?desde=${diaColombia(1)}`);
    assert.equal(manana.json.meta.total, 0);
  });

  test('parámetros inválidos responden 400', async () => {
    const r = await pedir('GET', '/ventas?desde=2026-13-01&estado=pagada&limite=500');
    esError(r, 400, 'VALIDACION');
    assert.deepEqual(camposConError(r), ['desde', 'estado', 'limite']);
    const alReves = await pedir('GET', `/ventas?desde=${diaColombia(0)}&hasta=${diaColombia(-1)}`);
    assert.deepEqual(camposConError(alReves), ['hasta']);
  });

  test('comprobante: el dueño y el administrador lo ven; otro empleado recibe 404', async () => {
    const propia = await pedir('GET', `/ventas/${ventaAna.id}`, { como: 'ana' });
    assert.equal(propia.status, 200);
    assert.deepEqual(Object.keys(propia.json.data), CAMPOS_VENTA);

    assert.equal((await pedir('GET', `/ventas/${ventaAna.id}`)).status, 200);
    esError(await pedir('GET', `/ventas/${ventaAna.id}`, { como: 'beto' }), 404, 'NO_ENCONTRADO');
    esError(await pedir('GET', '/ventas/2147483647'), 404, 'NO_ENCONTRADO');
    esError(await pedir('GET', '/ventas/abc'), 400, 'VALIDACION');
  });
});
