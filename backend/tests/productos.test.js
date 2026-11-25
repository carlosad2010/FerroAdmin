// Pruebas de las rutas de productos (T15): GET, POST, PUT, PATCH y DELETE de /api/productos.
// Llaman a las rutas reales por HTTP y comparan cada respuesta con CONTRATO_API.md §5.5.
// La documentación con ejemplos está en backend/docs/API_PRODUCTOS.md.
//
// Cómo ejecutarlas, desde backend/:   npm test
//
// Requisitos:
//   - backend/.env con DATABASE_URL.
//   - La base creada con sql/setup.sql (necesita al menos una categoría: sql/seed.sql).
// Crean productos cuyo nombre empieza por "T15 prueba" y los eliminan al terminar.

import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import cookieParser from 'cookie-parser';
import jwt from 'jsonwebtoken';
import { pool } from '../config/db.js';
import productosRoutes from '../routes/productos.js';

// El middleware verifica el token con JWT_SECRET. Si el .env no lo trae,
// se usa uno solo para estas pruebas (no se guarda en ningún archivo).
process.env.JWT_SECRET ||= 'secreto-solo-para-pruebas';

const PREFIJO = 'T15 prueba';
// Orden del objeto Producto del contrato v2 (§5.1, T39).
const CAMPOS_PRODUCTO = [
  'id', 'nombre', 'categoria', 'precio', 'tarifaIva', 'stock', 'estado',
  'proveedor', 'activo', 'imagenUrl', 'creadoEn', 'actualizadoEn',
];

let servidor;
let base;
let cookie;
let categoriaId;
let contador = 0;

// Nombre único para que las pruebas no choquen entre sí ni con datos reales.
const nombreUnico = (texto = 'producto') => `${PREFIJO} ${texto} ${Date.now()}-${++contador}`;

// Hace una petición a /api/productos. Devuelve el estado y el cuerpo JSON (null si viene vacío).
async function pedir(metodo, ruta = '', { cuerpo, crudo, sesion = true } = {}) {
  const headers = {};
  if (sesion) headers.Cookie = typeof sesion === 'string' ? sesion : cookie;
  if (cuerpo !== undefined || crudo !== undefined) headers['Content-Type'] = 'application/json';

  const respuesta = await fetch(`${base}${ruta}`, {
    method: metodo,
    headers,
    body: crudo ?? (cuerpo !== undefined ? JSON.stringify(cuerpo) : undefined),
  });
  const texto = await respuesta.text();
  return { status: respuesta.status, json: texto ? JSON.parse(texto) : null };
}

// Crea un producto válido y devuelve el objeto Producto de la respuesta.
async function crear(extra = {}) {
  const r = await pedir('POST', '', {
    cuerpo: { nombre: nombreUnico(), categoriaId, precio: 1000, stock: 10, ...extra },
  });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  return r.json.data;
}

// Comprueba que la respuesta sea un error con la forma del contrato §3.2.
function esError(r, status, codigo) {
  assert.equal(r.status, status, JSON.stringify(r.json));
  assert.equal(r.json.error.codigo, codigo);
  assert.equal(typeof r.json.error.mensaje, 'string');
}

const camposConError = (r) => r.json.error.detalles.map((d) => d.campo);

before(async () => {
  // Misma configuración que server.js, pero solo con las rutas de productos
  // y en un puerto libre, para no depender de que el servidor esté encendido.
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api/productos', productosRoutes);
  app.use((err, req, res, next) => {
    if (err.type === 'entity.parse.failed') {
      return res.status(400).json({
        error: { codigo: 'VALIDACION', mensaje: 'El cuerpo de la petición no es un JSON válido' },
      });
    }
    return res.status(500).json({
      error: { codigo: 'ERROR_INTERNO', mensaje: 'Ocurrió un error interno en el servidor' },
    });
  });

  await new Promise((listo) => {
    servidor = app.listen(0, listo);
  });
  base = `http://localhost:${servidor.address().port}/api/productos`;
  cookie = `ferro_token=${jwt.sign({ sub: 1 }, process.env.JWT_SECRET, { expiresIn: '5m' })}`;

  const categorias = await pool.query('SELECT id FROM categorias ORDER BY id LIMIT 1');
  assert.equal(categorias.rows.length, 1, 'No hay categorías: ejecuta sql/seed.sql');
  categoriaId = categorias.rows[0].id;
});

after(async () => {
  // T39: el ajuste de stock deja movimientos y actividad; se borran antes que los productos.
  await pool.query(
    'DELETE FROM movimientos_inventario WHERE producto_id IN (SELECT id FROM productos WHERE nombre LIKE $1)',
    [`${PREFIJO}%`]
  );
  await pool.query('DELETE FROM actividad WHERE descripcion LIKE $1', [`%${PREFIJO}%`]);
  await pool.query('DELETE FROM productos WHERE nombre LIKE $1', [`${PREFIJO}%`]);
  await new Promise((listo) => servidor.close(listo));
  await pool.end();
});

// ---------- Sesión ----------

describe('sesión', () => {
  const rutas = [
    ['GET', ''],
    ['GET', '/1'],
    ['POST', ''],
    ['PUT', '/1'],
    ['PATCH', '/1/stock'],
    ['DELETE', '/1'],
  ];

  for (const [metodo, ruta] of rutas) {
    test(`${metodo} /api/productos${ruta} sin cookie responde 401`, async () => {
      const r = await pedir(metodo, ruta, { sesion: false });
      esError(r, 401, 'NO_AUTENTICADO');
    });
  }

  test('un token inválido responde 401', async () => {
    const r = await pedir('GET', '', { sesion: 'ferro_token=esto.no.es.un.token' });
    esError(r, 401, 'NO_AUTENTICADO');
  });

  test('un token firmado con otra clave responde 401', async () => {
    const falso = jwt.sign({ sub: 1 }, 'otra-clave');
    const r = await pedir('GET', '', { sesion: `ferro_token=${falso}` });
    esError(r, 401, 'NO_AUTENTICADO');
  });
});

// ---------- GET /api/productos ----------

describe('GET /api/productos', () => {
  test('responde 200 con data y meta', async () => {
    await crear();
    const r = await pedir('GET');

    assert.equal(r.status, 200);
    assert.ok(Array.isArray(r.json.data));
    assert.deepEqual(Object.keys(r.json.meta), ['total', 'pagina', 'limite', 'totalPaginas']);
    assert.equal(r.json.meta.pagina, 1);
    assert.equal(r.json.meta.limite, 20);
  });

  test('cada producto tiene la forma del contrato', async () => {
    const creado = await crear({ precio: 28500.5 });
    const r = await pedir('GET', `?buscar=${encodeURIComponent(creado.nombre)}`);
    const producto = r.json.data[0];

    assert.deepEqual(Object.keys(producto), CAMPOS_PRODUCTO);
    assert.equal(typeof producto.precio, 'number'); // no "28500.50" como texto
    assert.equal(producto.precio, 28500.5);
    assert.deepEqual(Object.keys(producto.categoria), ['id', 'nombre']);
    assert.match(producto.creadoEn, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  });

  test('limite y pagina reparten los resultados', async () => {
    const marca = nombreUnico('paginado');
    await crear({ nombre: `${marca} A` });
    await crear({ nombre: `${marca} B` });
    await crear({ nombre: `${marca} C` });
    const filtro = `buscar=${encodeURIComponent(marca)}`;

    const p1 = await pedir('GET', `?${filtro}&limite=2&pagina=1`);
    const p2 = await pedir('GET', `?${filtro}&limite=2&pagina=2`);

    assert.deepEqual(p1.json.data.map((p) => p.nombre), [`${marca} A`, `${marca} B`]);
    assert.deepEqual(p2.json.data.map((p) => p.nombre), [`${marca} C`]);
    assert.deepEqual(p1.json.meta, { total: 3, pagina: 1, limite: 2, totalPaginas: 2 });
  });

  test('orden y direccion ordenan por la columna pedida', async () => {
    const marca = nombreUnico('orden');
    await crear({ nombre: `${marca} A`, precio: 300, stock: 1 });
    await crear({ nombre: `${marca} B`, precio: 100, stock: 3 });
    await crear({ nombre: `${marca} C`, precio: 200, stock: 2 });
    const filtro = `buscar=${encodeURIComponent(marca)}`;

    const porPrecio = await pedir('GET', `?${filtro}&orden=precio`);
    const porStock = await pedir('GET', `?${filtro}&orden=stock&direccion=desc`);
    const porNombre = await pedir('GET', `?${filtro}&orden=nombre&direccion=desc`);

    assert.deepEqual(porPrecio.json.data.map((p) => p.precio), [100, 200, 300]);
    assert.deepEqual(porStock.json.data.map((p) => p.stock), [3, 2, 1]);
    assert.deepEqual(porNombre.json.data.map((p) => p.nombre), [`${marca} C`, `${marca} B`, `${marca} A`]);
  });

  test('categoriaId filtra por categoría', async () => {
    await crear();
    const r = await pedir('GET', `?categoriaId=${categoriaId}&limite=100`);

    assert.equal(r.status, 200);
    assert.ok(r.json.data.length > 0);
    assert.ok(r.json.data.every((p) => p.categoria.id === categoriaId));
  });

  test('sin resultados responde 200 con lista vacía (no 404)', async () => {
    const r = await pedir('GET', `?buscar=${encodeURIComponent(nombreUnico('inexistente'))}`);

    assert.equal(r.status, 200);
    assert.deepEqual(r.json.data, []);
    assert.equal(r.json.meta.total, 0);
  });

  const invalidos = [
    ['pagina=0', 'pagina'],
    ['pagina=abc', 'pagina'],
    ['limite=0', 'limite'],
    ['limite=101', 'limite'],
    ['orden=id', 'orden'],
    ['direccion=arriba', 'direccion'],
    ['categoriaId=abc', 'categoriaId'],
    [`buscar=${'a'.repeat(101)}`, 'buscar'],
  ];

  for (const [consulta, campo] of invalidos) {
    test(`?${consulta.slice(0, 24)} responde 400 en el campo ${campo}`, async () => {
      const r = await pedir('GET', `?${consulta}`);
      esError(r, 400, 'VALIDACION');
      assert.deepEqual(camposConError(r), [campo]);
    });
  }

  test('varios parámetros inválidos se informan todos a la vez', async () => {
    const r = await pedir('GET', '?pagina=0&limite=500&orden=nada');
    esError(r, 400, 'VALIDACION');
    assert.deepEqual(camposConError(r), ['pagina', 'limite', 'orden']);
  });
});

// ---------- GET /api/productos/:id ----------

describe('GET /api/productos/:id', () => {
  test('responde 200 con el producto', async () => {
    const creado = await crear();
    const r = await pedir('GET', `/${creado.id}`);

    assert.equal(r.status, 200);
    assert.deepEqual(r.json.data, creado);
  });

  test('un id que no existe responde 404', async () => {
    const r = await pedir('GET', '/2147483647');
    esError(r, 404, 'NO_ENCONTRADO');
  });

  for (const id of ['abc', '0', '-1', '1.5', '99999999999']) {
    test(`el id "${id}" responde 400`, async () => {
      const r = await pedir('GET', `/${id}`);
      esError(r, 400, 'VALIDACION');
      assert.deepEqual(camposConError(r), ['id']);
    });
  }
});

// ---------- POST /api/productos ----------

describe('POST /api/productos', () => {
  test('responde 201 con el producto creado', async () => {
    const nombre = nombreUnico('nuevo');
    const r = await pedir('POST', '', { cuerpo: { nombre, categoriaId, precio: 28500, stock: 12 } });

    assert.equal(r.status, 201);
    assert.deepEqual(Object.keys(r.json.data), CAMPOS_PRODUCTO);
    assert.equal(r.json.data.nombre, nombre);
    assert.equal(r.json.data.categoria.id, categoriaId);
    assert.equal(r.json.data.precio, 28500);
    assert.equal(r.json.data.stock, 12);
    assert.equal(r.json.data.creadoEn, r.json.data.actualizadoEn);
  });

  test('quita los espacios sobrantes del nombre', async () => {
    const nombre = nombreUnico('espacios');
    const creado = await crear({ nombre: `   ${nombre}   ` });
    assert.equal(creado.nombre, nombre);
  });

  test('ignora id, creadoEn y actualizadoEn si vienen en el cuerpo', async () => {
    const creado = await crear({ id: 1, creadoEn: '2000-01-01T00:00:00.000Z', actualizadoEn: 'x' });
    assert.notEqual(creado.id, 1);
    assert.notEqual(creado.creadoEn, '2000-01-01T00:00:00.000Z');
  });

  test('acepta precio 0, stock 0 y precio con 2 decimales', async () => {
    const creado = await crear({ precio: 0.07, stock: 0 });
    assert.equal(creado.precio, 0.07);
    assert.equal(creado.stock, 0);

    const gratis = await crear({ precio: 0 });
    assert.equal(gratis.precio, 0);
  });

  test('un cuerpo vacío responde 400 con los 4 campos', async () => {
    const r = await pedir('POST', '', { cuerpo: {} });
    esError(r, 400, 'VALIDACION');
    assert.deepEqual(camposConError(r), ['nombre', 'categoriaId', 'precio', 'stock']);
  });

  const invalidos = [
    ['nombre de 1 carácter', { nombre: 'a' }, 'nombre'],
    ['nombre de 121 caracteres', { nombre: 'a'.repeat(121) }, 'nombre'],
    ['nombre que no es texto', { nombre: 123 }, 'nombre'],
    ['categoriaId como texto', { categoriaId: '2' }, 'categoriaId'],
    ['categoriaId decimal', { categoriaId: 1.5 }, 'categoriaId'],
    ['precio negativo', { precio: -1 }, 'precio'],
    ['precio con 3 decimales', { precio: 1.234 }, 'precio'],
    ['precio como texto', { precio: '100' }, 'precio'],
    ['stock negativo', { stock: -1 }, 'stock'],
    ['stock decimal', { stock: 2.5 }, 'stock'],
  ];

  for (const [caso, cambio, campo] of invalidos) {
    test(`${caso} responde 400 en el campo ${campo}`, async () => {
      const r = await pedir('POST', '', {
        cuerpo: { nombre: nombreUnico(), categoriaId, precio: 1000, stock: 1, ...cambio },
      });
      esError(r, 400, 'VALIDACION');
      assert.deepEqual(camposConError(r), [campo]);
    });
  }

  test('una categoría que no existe responde 400 en categoriaId', async () => {
    const r = await pedir('POST', '', {
      cuerpo: { nombre: nombreUnico(), categoriaId: 2147483647, precio: 1, stock: 1 },
    });
    esError(r, 400, 'VALIDACION');
    assert.deepEqual(camposConError(r), ['categoriaId']);
  });

  test('un nombre repetido responde 409, sin distinguir mayúsculas', async () => {
    const creado = await crear();
    const r = await pedir('POST', '', {
      cuerpo: { nombre: creado.nombre.toUpperCase(), categoriaId, precio: 1, stock: 1 },
    });
    esError(r, 409, 'CONFLICTO');
  });

  test('un JSON mal formado responde 400', async () => {
    const r = await pedir('POST', '', { crudo: '{"nombre": ' });
    esError(r, 400, 'VALIDACION');
  });
});

// ---------- Imagen del producto (campo opcional imagenUrl) ----------

describe('imagen del producto', () => {
  // Envía el producto como formulario multipart, que es como viaja un archivo.
  async function crearConArchivo(archivo, tipo, extra = {}) {
    const formulario = new FormData();
    formulario.set('nombre', nombreUnico('archivo'));
    formulario.set('categoriaId', String(categoriaId));
    formulario.set('precio', '1000');
    formulario.set('stock', '1');
    for (const [campo, valor] of Object.entries(extra)) formulario.set(campo, valor);
    formulario.set('imagen', new Blob([archivo], { type: tipo }), 'imagen');

    const respuesta = await fetch(base, { method: 'POST', headers: { Cookie: cookie }, body: formulario });
    return { status: respuesta.status, json: await respuesta.json() };
  }

  test('sin imagenUrl el producto se crea con imagenUrl null', async () => {
    const creado = await crear();
    assert.equal(creado.imagenUrl, null);
  });

  test('una URL http o https se guarda tal cual', async () => {
    const imagenUrl = 'https://ejemplo.com/fotos/martillo.png';
    const creado = await crear({ imagenUrl });
    assert.equal(creado.imagenUrl, imagenUrl);

    const leido = await pedir('GET', `/${creado.id}`);
    assert.equal(leido.json.data.imagenUrl, imagenUrl);
  });

  test('imagenUrl vacía o null equivale a no enviar imagen', async () => {
    assert.equal((await crear({ imagenUrl: '' })).imagenUrl, null);
    assert.equal((await crear({ imagenUrl: '   ' })).imagenUrl, null);
    assert.equal((await crear({ imagenUrl: null })).imagenUrl, null);
  });

  const invalidas = [
    ['un texto que no es URL', 'esto no es una url'],
    ['una URL que no es http ni https', 'ftp://ejemplo.com/foto.png'],
    ['una URL de más de 2048 caracteres', `https://ejemplo.com/${'a'.repeat(2048)}`],
    ['un valor que no es texto', 123],
  ];

  for (const [caso, imagenUrl] of invalidas) {
    test(`${caso} responde 400 en el campo imagenUrl`, async () => {
      const r = await pedir('POST', '', {
        cuerpo: { nombre: nombreUnico(), categoriaId, precio: 1000, stock: 1, imagenUrl },
      });
      esError(r, 400, 'VALIDACION');
      assert.deepEqual(camposConError(r), ['imagenUrl']);
    });
  }

  // T39: el PUT ya puede cambiar o quitar la imagen (§5.5).
  test('PUT sin imagenUrl conserva la imagen; con imagenUrl la cambia; con null la quita', async () => {
    const imagenUrl = 'https://ejemplo.com/fotos/taladro.png';
    const creado = await crear({ imagenUrl });
    const campos = { nombre: creado.nombre, categoriaId, precio: 1000, stock: 10 };

    const conserva = await pedir('PUT', `/${creado.id}`, { cuerpo: campos });
    assert.equal(conserva.json.data.imagenUrl, imagenUrl);

    const cambia = await pedir('PUT', `/${creado.id}`, { cuerpo: { ...campos, imagenUrl: 'https://otra.com/x.png' } });
    assert.equal(cambia.status, 200);
    assert.equal(cambia.json.data.imagenUrl, 'https://otra.com/x.png');

    const quita = await pedir('PUT', `/${creado.id}`, { cuerpo: { ...campos, imagenUrl: null } });
    assert.equal(quita.json.data.imagenUrl, null);
  });

  test('PUT con una imagenUrl inválida responde 400', async () => {
    const creado = await crear();
    const r = await pedir('PUT', `/${creado.id}`, {
      cuerpo: { nombre: creado.nombre, categoriaId, precio: 1000, stock: 10, imagenUrl: 'ftp://x.com/a.png' },
    });
    esError(r, 400, 'VALIDACION');
    assert.deepEqual(camposConError(r), ['imagenUrl']);
  });

  test('un archivo que no es JPEG, PNG ni WebP responde 400', async () => {
    const r = await crearConArchivo('hola', 'text/plain');
    esError(r, 400, 'VALIDACION');
    assert.equal(r.json.error.mensaje, 'El archivo debe ser JPEG, PNG o WebP');
  });

  test('un archivo que dice ser PNG pero no lo es responde 400', async () => {
    const r = await crearConArchivo('esto no es una imagen', 'image/png');
    esError(r, 400, 'VALIDACION');
    assert.equal(r.json.error.mensaje, 'El archivo debe ser una imagen JPEG, PNG o WebP válida');
  });

  test('enviar archivo y URL a la vez responde 400', async () => {
    const r = await crearConArchivo('x', 'image/png', { imagenUrl: 'https://ejemplo.com/a.png' });
    esError(r, 400, 'VALIDACION');
    assert.deepEqual(camposConError(r), ['imagenUrl']);
  });

  test('un archivo de más de 4 MB responde 400', async () => {
    const r = await crearConArchivo(new Uint8Array(4 * 1024 * 1024 + 1), 'image/png');
    esError(r, 400, 'VALIDACION');
    assert.equal(r.json.error.mensaje, 'La imagen no puede superar 4 MB');
  });

  test('con archivo, los campos del formulario siguen validándose', async () => {
    const r = await crearConArchivo('x', 'image/png', { precio: 'abc', stock: '-1' });
    esError(r, 400, 'VALIDACION');
    assert.deepEqual(camposConError(r), ['precio', 'stock']);
  });
});

// ---------- PUT /api/productos/:id ----------

describe('PUT /api/productos/:id', () => {
  test('responde 200, reemplaza los 4 campos y renueva actualizadoEn', async () => {
    const creado = await crear();
    const nombre = nombreUnico('editado');
    const r = await pedir('PUT', `/${creado.id}`, {
      cuerpo: { nombre, categoriaId, precio: 35000.5, stock: 3 },
    });

    assert.equal(r.status, 200);
    assert.equal(r.json.data.id, creado.id);
    assert.equal(r.json.data.nombre, nombre);
    assert.equal(r.json.data.precio, 35000.5);
    assert.equal(r.json.data.stock, 3);
    assert.equal(r.json.data.creadoEn, creado.creadoEn);
    assert.ok(r.json.data.actualizadoEn >= creado.actualizadoEn);
  });

  test('guardar un producto con su mismo nombre no es conflicto', async () => {
    const creado = await crear();
    const r = await pedir('PUT', `/${creado.id}`, {
      cuerpo: { nombre: creado.nombre, categoriaId, precio: 5, stock: 5 },
    });
    assert.equal(r.status, 200);
  });

  test('si faltan campos responde 400 (el reemplazo es completo)', async () => {
    const creado = await crear();
    const r = await pedir('PUT', `/${creado.id}`, { cuerpo: { nombre: nombreUnico() } });
    esError(r, 400, 'VALIDACION');
    assert.deepEqual(camposConError(r), ['categoriaId', 'precio', 'stock']);
  });

  test('un id que no existe responde 404', async () => {
    const r = await pedir('PUT', '/2147483647', {
      cuerpo: { nombre: nombreUnico(), categoriaId, precio: 1, stock: 1 },
    });
    esError(r, 404, 'NO_ENCONTRADO');
  });

  test('usar el nombre de otro producto responde 409', async () => {
    const uno = await crear();
    const otro = await crear();
    const r = await pedir('PUT', `/${otro.id}`, {
      cuerpo: { nombre: uno.nombre, categoriaId, precio: 1, stock: 1 },
    });
    esError(r, 409, 'CONFLICTO');
  });

  test('un id que no es número responde 400', async () => {
    const r = await pedir('PUT', '/abc', {
      cuerpo: { nombre: nombreUnico(), categoriaId, precio: 1, stock: 1 },
    });
    esError(r, 400, 'VALIDACION');
  });
});

// ---------- PATCH /api/productos/:id/stock ----------

describe('PATCH /api/productos/:id/stock', () => {
  test('una cantidad positiva suma y una negativa resta', async () => {
    const creado = await crear({ stock: 10 });

    const entrada = await pedir('PATCH', `/${creado.id}/stock`, { cuerpo: { cantidad: 5 } });
    assert.equal(entrada.status, 200);
    assert.equal(entrada.json.data.stock, 15);
    assert.deepEqual(Object.keys(entrada.json.data), CAMPOS_PRODUCTO);

    const salida = await pedir('PATCH', `/${creado.id}/stock`, { cuerpo: { cantidad: -15 } });
    assert.equal(salida.status, 200);
    assert.equal(salida.json.data.stock, 0);
  });

  test('una salida mayor que el stock responde 409 y no cambia el stock', async () => {
    const creado = await crear({ stock: 2 });
    const r = await pedir('PATCH', `/${creado.id}/stock`, { cuerpo: { cantidad: -3 } });
    esError(r, 409, 'STOCK_INSUFICIENTE');

    const despues = await pedir('GET', `/${creado.id}`);
    assert.equal(despues.json.data.stock, 2);
  });

  for (const cantidad of [0, 1.5, '3', null]) {
    test(`la cantidad ${JSON.stringify(cantidad)} responde 400`, async () => {
      const creado = await crear();
      const r = await pedir('PATCH', `/${creado.id}/stock`, { cuerpo: { cantidad } });
      esError(r, 400, 'VALIDACION');
      assert.deepEqual(camposConError(r), ['cantidad']);
    });
  }

  test('sin cuerpo responde 400', async () => {
    const creado = await crear();
    const r = await pedir('PATCH', `/${creado.id}/stock`);
    esError(r, 400, 'VALIDACION');
  });

  test('un id que no existe responde 404', async () => {
    const r = await pedir('PATCH', '/2147483647/stock', { cuerpo: { cantidad: 1 } });
    esError(r, 404, 'NO_ENCONTRADO');
  });

  test('un stock que no cabe en un entero responde 400', async () => {
    const creado = await crear({ stock: 10 });
    const r = await pedir('PATCH', `/${creado.id}/stock`, { cuerpo: { cantidad: 2147483647 } });
    esError(r, 400, 'VALIDACION');
  });

  test('10 salidas simultáneas con stock 3: pasan 3 y el stock queda en 0', async () => {
    const creado = await crear({ stock: 3 });
    const respuestas = await Promise.all(
      Array.from({ length: 10 }, () =>
        pedir('PATCH', `/${creado.id}/stock`, { cuerpo: { cantidad: -1 } })
      )
    );

    assert.equal(respuestas.filter((r) => r.status === 200).length, 3);
    assert.equal(respuestas.filter((r) => r.status === 409).length, 7);

    const despues = await pedir('GET', `/${creado.id}`);
    assert.equal(despues.json.data.stock, 0);
  });
});

// ---------- DELETE /api/productos/:id ----------

describe('DELETE /api/productos/:id', () => {
  test('responde 204 sin cuerpo y el producto deja de existir', async () => {
    const creado = await crear();
    const r = await pedir('DELETE', `/${creado.id}`);

    assert.equal(r.status, 204);
    assert.equal(r.json, null);

    const despues = await pedir('GET', `/${creado.id}`);
    esError(despues, 404, 'NO_ENCONTRADO');
  });

  test('eliminar dos veces responde 404 la segunda', async () => {
    const creado = await crear();
    await pedir('DELETE', `/${creado.id}`);
    const r = await pedir('DELETE', `/${creado.id}`);
    esError(r, 404, 'NO_ENCONTRADO');
  });

  test('un id que no es número responde 400', async () => {
    const r = await pedir('DELETE', '/abc');
    esError(r, 400, 'VALIDACION');
  });
});

// ---------- Consultas SQL parametrizadas ----------

describe('consultas SQL parametrizadas', () => {
  const ATAQUE = "'); DROP TABLE productos; --";

  test('un nombre con SQL se guarda como texto, tal cual', async () => {
    const nombre = `${nombreUnico()} ${ATAQUE}`;
    const creado = await crear({ nombre });
    assert.equal(creado.nombre, nombre);

    const leido = await pedir('GET', `/${creado.id}`);
    assert.equal(leido.json.data.nombre, nombre);
  });

  test('SQL en el parámetro buscar no encuentra nada ni rompe la consulta', async () => {
    const r = await pedir('GET', `?buscar=${encodeURIComponent("' OR '1'='1")}`);
    assert.equal(r.status, 200);
    assert.deepEqual(r.json.data, []);
  });

  test('SQL en el id de la URL se rechaza antes de llegar a la base de datos', async () => {
    for (const id of ['1 OR 1=1', '1;DROP TABLE productos']) {
      const r = await pedir('DELETE', `/${encodeURIComponent(id)}`);
      esError(r, 400, 'VALIDACION');
    }
  });

  test('SQL en orden y direccion se rechaza: solo valen los valores de la lista', async () => {
    const r = await pedir('GET', `?orden=${encodeURIComponent('nombre; DROP TABLE productos')}`);
    esError(r, 400, 'VALIDACION');
  });

  test('después de los intentos, la tabla productos sigue existiendo', async () => {
    const r = await pedir('GET');
    assert.equal(r.status, 200);
  });
});

// ---------- T39: IVA, proveedor, estado, activo, permisos finos, movimientos ----------

describe('T39: IVA, proveedor habitual, inactivos y movimientos', () => {
  let cookieEmpleado;
  let empleadoId;
  let proveedorActivo;
  let proveedorInactivo;

  // Un documento distinto en cada ejecución, para no chocar con el índice único.
  const documento = () => String(Date.now()).slice(-9) + String(++contador);

  before(async () => {
    const empleado = await pool.query(
      `INSERT INTO usuarios (nombre, email, password_hash, rol, es_empleado, activo)
       VALUES ($1, $2, 'hash-de-prueba', 'empleado', true, true)
       RETURNING id`,
      [`${PREFIJO} empleado`, `t39.empleado.${Date.now()}@ejemplo.com`]
    );
    empleadoId = empleado.rows[0].id;
    cookieEmpleado = `ferro_token=${jwt.sign({ sub: empleadoId }, process.env.JWT_SECRET, { expiresIn: '5m' })}`;

    const crearProveedor = async (razonSocial, activo) => {
      const r = await pool.query(
        `INSERT INTO proveedores (tipo_persona, tipo_documento, numero_documento, digito_verificacion,
                                  razon_social, correo, activo)
         VALUES ('empresa', 'NIT', $1, '7', $2, 'ventas@proveedor-prueba.com', $3)
         RETURNING id`,
        [documento(), razonSocial, activo]
      );
      return { id: r.rows[0].id, nombre: razonSocial };
    };
    proveedorActivo = await crearProveedor(`${PREFIJO} Distribuidora Andina`, true);
    proveedorInactivo = await crearProveedor(`${PREFIJO} Proveedor viejo`, false);
  });

  after(async () => {
    // Primero se sueltan los productos de prueba de los proveedores (la FK es RESTRICT).
    await pool.query('UPDATE productos SET proveedor_id = NULL WHERE nombre LIKE $1', [`${PREFIJO}%`]);
    await pool.query('DELETE FROM proveedores WHERE id = ANY($1)', [[proveedorActivo.id, proveedorInactivo.id]]);
    await pool.query('DELETE FROM actividad WHERE usuario_id = $1', [empleadoId]);
    await pool.query('UPDATE movimientos_inventario SET usuario_id = NULL WHERE usuario_id = $1', [empleadoId]);
    await pool.query('DELETE FROM usuarios WHERE id = $1', [empleadoId]);
  });

  const comoEmpleado = (metodo, ruta, opciones = {}) =>
    pedir(metodo, ruta, { ...opciones, sesion: cookieEmpleado });

  const camposDe = (p, extra = {}) => ({
    nombre: p.nombre,
    categoriaId: p.categoria.id,
    precio: p.precio,
    stock: p.stock,
    ...extra,
  });

  const ultimaActividad = async (texto) => {
    const r = await pool.query(
      'SELECT tipo, usuario_id FROM actividad WHERE descripcion LIKE $1 ORDER BY id DESC LIMIT 1',
      [`%${texto}%`]
    );
    return r.rows[0];
  };

  // --- objeto Producto ---

  test('sin tarifaIva ni proveedor: IVA 19 %, sin proveedor y activo', async () => {
    const creado = await crear();
    assert.equal(creado.tarifaIva, 19);
    assert.equal(creado.proveedor, null);
    assert.equal(creado.activo, true);
  });

  test('estado según el stock: 0 agotado, 1 a 5 bajo, 6 o más disponible', async () => {
    assert.equal((await crear({ stock: 0 })).estado, 'agotado');
    assert.equal((await crear({ stock: 5 })).estado, 'bajo');
    assert.equal((await crear({ stock: 6 })).estado, 'disponible');
  });

  test('acepta tarifaIva 0, 5 y 19', async () => {
    for (const tarifaIva of [0, 5, 19]) {
      assert.equal((await crear({ tarifaIva })).tarifaIva, tarifaIva);
    }
  });

  for (const tarifaIva of [7, '19', 19.5, null]) {
    test(`tarifaIva ${JSON.stringify(tarifaIva)} responde 400 en el campo tarifaIva`, async () => {
      const r = await pedir('POST', '', {
        cuerpo: { nombre: nombreUnico(), categoriaId, precio: 1000, stock: 1, tarifaIva },
      });
      esError(r, 400, 'VALIDACION');
      assert.deepEqual(camposConError(r), ['tarifaIva']);
    });
  }

  test('crear con un proveedor activo lo devuelve con id y nombre', async () => {
    const creado = await crear({ proveedorId: proveedorActivo.id });
    assert.deepEqual(creado.proveedor, proveedorActivo);
  });

  test('un proveedor que no existe o está inactivo responde 400 en proveedorId', async () => {
    for (const proveedorId of [2147483647, proveedorInactivo.id]) {
      const r = await pedir('POST', '', {
        cuerpo: { nombre: nombreUnico(), categoriaId, precio: 1, stock: 1, proveedorId },
      });
      esError(r, 400, 'VALIDACION');
      assert.deepEqual(camposConError(r), ['proveedorId']);
    }
  });

  test('proveedorId que no es entero responde 400', async () => {
    const r = await pedir('POST', '', {
      cuerpo: { nombre: nombreUnico(), categoriaId, precio: 1, stock: 1, proveedorId: 'tres' },
    });
    esError(r, 400, 'VALIDACION');
    assert.deepEqual(camposConError(r), ['proveedorId']);
  });

  // --- GET con proveedorId e incluirInactivos ---

  test('GET ?proveedorId= trae solo los productos de ese proveedor', async () => {
    const delProveedor = await crear({ proveedorId: proveedorActivo.id });
    await crear();
    const r = await pedir('GET', `?proveedorId=${proveedorActivo.id}&limite=100`);

    assert.equal(r.status, 200);
    assert.ok(r.json.data.some((p) => p.id === delProveedor.id));
    assert.ok(r.json.data.every((p) => p.proveedor?.id === proveedorActivo.id));
  });

  test('GET con proveedorId o incluirInactivos inválidos responde 400', async () => {
    const r = await pedir('GET', '?proveedorId=abc&incluirInactivos=si');
    esError(r, 400, 'VALIDACION');
    assert.deepEqual(camposConError(r), ['proveedorId', 'incluirInactivos']);
  });

  test('los inactivos no salen en la lista; el administrador los ve con incluirInactivos=true', async () => {
    const creado = await crear();
    const r = await pedir('PUT', `/${creado.id}`, { cuerpo: camposDe(creado, { activo: false }) });
    assert.equal(r.status, 200);
    assert.equal(r.json.data.activo, false);

    const filtro = `?buscar=${encodeURIComponent(creado.nombre)}`;
    assert.equal((await pedir('GET', filtro)).json.data.length, 0);
    assert.equal((await pedir('GET', `${filtro}&incluirInactivos=true`)).json.data.length, 1);
    // Para un Empleado, incluirInactivos se ignora.
    assert.equal((await comoEmpleado('GET', `${filtro}&incluirInactivos=true`)).json.data.length, 0);

    // Se puede reactivar.
    const reactivado = await pedir('PUT', `/${creado.id}`, { cuerpo: camposDe(creado, { activo: true }) });
    assert.equal(reactivado.json.data.activo, true);
  });

  test('activo que no es booleano responde 400', async () => {
    const creado = await crear();
    const r = await pedir('PUT', `/${creado.id}`, { cuerpo: camposDe(creado, { activo: 'no' }) });
    esError(r, 400, 'VALIDACION');
    assert.deepEqual(camposConError(r), ['activo']);
  });

  // --- PUT: lo opcional se conserva ---

  test('PUT sin tarifaIva ni proveedorId los conserva; proveedorId null quita el proveedor', async () => {
    const creado = await crear({ tarifaIva: 5, proveedorId: proveedorActivo.id });

    const conserva = await pedir('PUT', `/${creado.id}`, { cuerpo: camposDe(creado, { stock: 4 }) });
    assert.equal(conserva.json.data.tarifaIva, 5);
    assert.deepEqual(conserva.json.data.proveedor, proveedorActivo);

    const quita = await pedir('PUT', `/${creado.id}`, { cuerpo: camposDe(creado, { proveedorId: null }) });
    assert.equal(quita.json.data.proveedor, null);
  });

  // --- permisos finos del Empleado ---

  test('un Empleado puede editar el producto sin cambiar precio ni IVA', async () => {
    const creado = await crear({ tarifaIva: 19 });
    const nombre = nombreUnico('editado por empleado');
    const r = await comoEmpleado('PUT', `/${creado.id}`, {
      cuerpo: camposDe(creado, { nombre, tarifaIva: 19, stock: 3 }),
    });
    assert.equal(r.status, 200);
    assert.equal(r.json.data.nombre, nombre);
    assert.equal(r.json.data.stock, 3);
  });

  test('un Empleado que cambia el precio o la tarifa de IVA recibe 403 y nada cambia', async () => {
    const creado = await crear({ precio: 1000, tarifaIva: 19 });

    const precio = await comoEmpleado('PUT', `/${creado.id}`, { cuerpo: camposDe(creado, { precio: 2000 }) });
    esError(precio, 403, 'SIN_PERMISO');

    const iva = await comoEmpleado('PUT', `/${creado.id}`, { cuerpo: camposDe(creado, { tarifaIva: 5 }) });
    esError(iva, 403, 'SIN_PERMISO');

    const despues = await pedir('GET', `/${creado.id}`);
    assert.equal(despues.json.data.precio, 1000);
    assert.equal(despues.json.data.tarifaIva, 19);
  });

  test('un Empleado no puede inactivar ni eliminar productos', async () => {
    const creado = await crear();
    esError(await comoEmpleado('PUT', `/${creado.id}`, { cuerpo: camposDe(creado, { activo: false }) }), 403, 'SIN_PERMISO');
    esError(await comoEmpleado('DELETE', `/${creado.id}`), 403, 'SIN_PERMISO');
  });

  // --- movimientos y actividad ---

  test('PATCH stock registra un movimiento AJUSTE con quién y cuánto', async () => {
    const creado = await crear({ stock: 10 });
    const r = await comoEmpleado('PATCH', `/${creado.id}/stock`, { cuerpo: { cantidad: -4 } });
    assert.equal(r.status, 200);
    assert.equal(r.json.data.stock, 6);

    const movimientos = await pool.query(
      'SELECT tipo_movimiento, cantidad, usuario_id FROM movimientos_inventario WHERE producto_id = $1',
      [creado.id]
    );
    assert.deepEqual(movimientos.rows, [{ tipo_movimiento: 'AJUSTE', cantidad: -4, usuario_id: empleadoId }]);

    const actividad = await ultimaActividad(creado.nombre);
    assert.equal(actividad.tipo, 'stock_ajustado');
    assert.equal(actividad.usuario_id, empleadoId);
  });

  test('un ajuste rechazado (409) no deja movimiento', async () => {
    const creado = await crear({ stock: 1 });
    esError(await pedir('PATCH', `/${creado.id}/stock`, { cuerpo: { cantidad: -2 } }), 409, 'STOCK_INSUFICIENTE');
    const movimientos = await pool.query('SELECT 1 FROM movimientos_inventario WHERE producto_id = $1', [creado.id]);
    assert.equal(movimientos.rows.length, 0);
  });

  test('crear y editar quedan en la actividad', async () => {
    const creado = await crear();
    assert.equal((await ultimaActividad(creado.nombre)).tipo, 'producto_creado');

    await pedir('PUT', `/${creado.id}`, { cuerpo: camposDe(creado, { stock: 2 }) });
    assert.equal((await ultimaActividad(creado.nombre)).tipo, 'producto_editado');
  });

  // --- DELETE con historia ---

  test('DELETE de un producto con historia lo inactiva y responde 200', async () => {
    const creado = await crear({ stock: 5 });
    await pedir('PATCH', `/${creado.id}/stock`, { cuerpo: { cantidad: 1 } }); // deja un movimiento

    const r = await pedir('DELETE', `/${creado.id}`);
    assert.equal(r.status, 200);
    assert.deepEqual(Object.keys(r.json.data), CAMPOS_PRODUCTO);
    assert.equal(r.json.data.activo, false);
    assert.equal((await ultimaActividad(creado.nombre)).tipo, 'producto_inactivado');

    // Sigue existiendo (se puede consultar), pero ya no sale en la lista.
    assert.equal((await pedir('GET', `/${creado.id}`)).status, 200);
    assert.equal((await pedir('GET', `?buscar=${encodeURIComponent(creado.nombre)}`)).json.data.length, 0);

    // Repetir el DELETE no falla: sigue inactivo.
    const otraVez = await pedir('DELETE', `/${creado.id}`);
    assert.equal(otraVez.status, 200);
    assert.equal(otraVez.json.data.activo, false);
  });

  // --- multipart: los campos nuevos también se validan ---

  test('con archivo, tarifaIva y proveedorId del formulario también se validan', async () => {
    const formulario = new FormData();
    formulario.set('nombre', nombreUnico('archivo T39'));
    formulario.set('categoriaId', String(categoriaId));
    formulario.set('precio', '1000');
    formulario.set('stock', '1');
    formulario.set('tarifaIva', '7');
    formulario.set('proveedorId', 'abc');
    formulario.set('imagen', new Blob(['x'], { type: 'image/png' }), 'imagen.png');

    const respuesta = await fetch(base, { method: 'POST', headers: { Cookie: cookie }, body: formulario });
    const r = { status: respuesta.status, json: await respuesta.json() };
    esError(r, 400, 'VALIDACION');
    assert.deepEqual(camposConError(r), ['tarifaIva', 'proveedorId']);
  });

  test('el PUT acepta un archivo y rechaza los que no son imagen', async () => {
    const creado = await crear();
    const formulario = new FormData();
    formulario.set('nombre', creado.nombre);
    formulario.set('categoriaId', String(categoriaId));
    formulario.set('precio', '1000');
    formulario.set('stock', '10');
    formulario.set('imagen', new Blob(['hola'], { type: 'text/plain' }), 'nota.txt');

    const respuesta = await fetch(`${base}/${creado.id}`, { method: 'PUT', headers: { Cookie: cookie }, body: formulario });
    const r = { status: respuesta.status, json: await respuesta.json() };
    esError(r, 400, 'VALIDACION');
    assert.equal(r.json.error.mensaje, 'El archivo debe ser JPEG, PNG o WebP');
  });
});

// ---------- T32: filtro por estado del stock ----------

describe('T32: GET /api/productos?estado=', () => {
  test('cada estado trae solo los productos de su rango de stock', async () => {
    const marca = nombreUnico('estado');
    await crear({ nombre: `${marca} agotado`, stock: 0 });
    await crear({ nombre: `${marca} bajo 1`, stock: 1 });
    await crear({ nombre: `${marca} bajo 5`, stock: 5 });
    await crear({ nombre: `${marca} disponible`, stock: 6 });
    const filtro = `buscar=${encodeURIComponent(marca)}`;

    const nombres = async (estado) =>
      (await pedir('GET', `?${filtro}&estado=${estado}`)).json.data.map((p) => p.nombre);

    assert.deepEqual(await nombres('agotado'), [`${marca} agotado`]);
    assert.deepEqual(await nombres('bajo'), [`${marca} bajo 1`, `${marca} bajo 5`]);
    assert.deepEqual(await nombres('disponible'), [`${marca} disponible`]);
  });

  test('el estado se combina con orden y límite (panel "Stock bajo")', async () => {
    const marca = nombreUnico('panel');
    await crear({ nombre: `${marca} A`, stock: 4 });
    await crear({ nombre: `${marca} B`, stock: 2 });
    await crear({ nombre: `${marca} C`, stock: 9 });

    const r = await pedir('GET', `?buscar=${encodeURIComponent(marca)}&estado=bajo&orden=stock&limite=4`);
    assert.equal(r.status, 200);
    assert.deepEqual(r.json.data.map((p) => p.stock), [2, 4]);
    assert.ok(r.json.data.every((p) => p.estado === 'bajo'));
    assert.equal(r.json.meta.total, 2);
  });

  test('un estado que no existe responde 400 en el campo estado', async () => {
    const r = await pedir('GET', '?estado=critico');
    esError(r, 400, 'VALIDACION');
    assert.deepEqual(camposConError(r), ['estado']);
  });

  test('estado con texto de SQL se rechaza: solo valen los de la lista', async () => {
    const r = await pedir('GET', `?estado=${encodeURIComponent("bajo' OR 1=1 --")}`);
    esError(r, 400, 'VALIDACION');
  });
});
