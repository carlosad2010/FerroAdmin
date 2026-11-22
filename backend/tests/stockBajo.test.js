import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pool } from '../config/db.js';
import cron from 'node-cron';
import tareasRoutes from '../routes/tareas.js';
import { enviarAlertaStock } from '../services/correo.js';
import { programarValidacionStockBajo, validarStockBajo } from '../services/stockBajo.js';

const queryOriginal = pool.query;
const scheduleOriginal = cron.schedule;

const conConsulta = async (consulta, ejecutar) => {
  pool.query = consulta;
  try {
    return await ejecutar();
  } finally {
    pool.query = queryOriginal;
  }
};

const conVariables = async (variables, ejecutar) => {
  const originales = Object.fromEntries(
    Object.keys(variables).map((nombre) => [nombre, process.env[nombre]])
  );
  for (const [nombre, valor] of Object.entries(variables)) {
    if (valor === undefined) delete process.env[nombre];
    else process.env[nombre] = valor;
  }

  try {
    return await ejecutar();
  } finally {
    for (const [nombre, valor] of Object.entries(originales)) {
      if (valor === undefined) delete process.env[nombre];
      else process.env[nombre] = valor;
    }
  }
};

const crearRespuesta = () => ({
  statusCode: null,
  cuerpo: null,
  status(codigo) {
    this.statusCode = codigo;
    return this;
  },
  json(cuerpo) {
    this.cuerpo = cuerpo;
    return this;
  },
});

after(async () => {
  pool.query = queryOriginal;
  cron.schedule = scheduleOriginal;
  await pool.end();
});

test('clasifica stock bajo y agotados, y no envía si las alertas están desactivadas', async () => {
  const consultas = [];
  const resultado = await conVariables({ ENVIAR_ALERTAS_STOCK: 'false' }, () =>
    conConsulta(async (sql) => {
      consultas.push(sql);
      return {
        rows: [
          { id: 1, nombre: 'Agotado', stock: 0 },
          { id: 2, nombre: 'Pocas unidades', stock: 1 },
          { id: 3, nombre: 'Al límite', stock: 5 },
        ],
      };
    }, () => validarStockBajo(async () => assert.fail('No debe enviar correo')))
  );

  assert.match(consultas[0], /WHERE stock BETWEEN 0 AND 5/);
  assert.equal(consultas.length, 1);
  assert.deepEqual(resultado, { stockBajo: 2, agotados: 1, correoEnviado: false });
});

test('envía una sola alerta a los administradores activos cuando está habilitada', async () => {
  const consultas = [];
  const envios = [];
  const filasProductos = [
    { id: 1, nombre: 'Producto agotado', stock: 0 },
    { id: 2, nombre: 'Producto bajo', stock: 3 },
  ];

  const resultado = await conVariables({ ENVIAR_ALERTAS_STOCK: 'true' }, () =>
    conConsulta(async (sql) => {
      consultas.push(sql);
      if (sql.includes('FROM productos')) return { rows: filasProductos };
      assert.match(sql, /rol = 'administrador' AND activo = TRUE/);
      return { rows: [{ email: 'admin1@example.com' }, { email: 'admin2@example.com' }] };
    }, () =>
      validarStockBajo(async (correo) => {
        envios.push(correo);
      })
    )
  );

  assert.equal(consultas.length, 2);
  assert.match(consultas[1], /ORDER BY id ASC/);
  assert.deepEqual(resultado, { stockBajo: 1, agotados: 1, correoEnviado: true });
  assert.equal(envios.length, 1);
  assert.deepEqual(envios[0], {
    para: ['admin1@example.com', 'admin2@example.com'],
    stockBajo: [filasProductos[1]],
    agotados: [filasProductos[0]],
  });
});

test('no consulta destinatarios ni envía cuando no hay productos faltantes', async () => {
  let consultas = 0;
  const resultado = await conVariables({ ENVIAR_ALERTAS_STOCK: 'true' }, () =>
    conConsulta(async () => {
      consultas += 1;
      return { rows: [] };
    }, () => validarStockBajo(async () => assert.fail('No debe enviar correo')))
  );

  assert.equal(consultas, 1);
  assert.deepEqual(resultado, { stockBajo: 0, agotados: 0, correoEnviado: false });
});

test('falla explícitamente si no hay administradores activos o falla el envío', async () => {
  const filasProductos = [{ id: 1, nombre: 'Producto bajo', stock: 2 }];

  await conVariables({ ENVIAR_ALERTAS_STOCK: 'true' }, async () => {
    await conConsulta(async (sql) =>
      sql.includes('FROM productos') ? { rows: filasProductos } : { rows: [] },
    async () => {
      await assert.rejects(
        validarStockBajo(async () => assert.fail('No debe enviar sin destinatarios')),
        /No hay administradores activos/
      );
    });

    await conConsulta(async (sql) =>
      sql.includes('FROM productos')
        ? { rows: filasProductos }
        : { rows: [{ email: 'admin@example.com' }] },
    async () => {
      await assert.rejects(
        validarStockBajo(async () => {
          throw new Error('SMTP no disponible');
        }),
        /SMTP no disponible/
      );
    });
  });
});

test('el correo incluye ambas listas y escapa nombres de productos en HTML', async () => {
  const para = ['admin1@example.com', 'admin2@example.com'];
  let mensaje;

  await enviarAlertaStock(
    {
      para,
      stockBajo: [{ id: 1, nombre: '<Martillo & clavos>', stock: 3 }],
      agotados: [{ id: 2, nombre: 'Serrucho', stock: 0 }],
    },
    async (correo) => {
      mensaje = correo;
      return { accepted: para, rejected: [] };
    }
  );

  assert.deepEqual(mensaje.para, para);
  assert.match(mensaje.texto, /<Martillo & clavos>: 3 unidad\(es\)/);
  assert.match(mensaje.texto, /Serrucho: 0 unidad\(es\)/);
  assert.match(mensaje.html, /&lt;Martillo &amp; clavos&gt;: 3 unidad\(es\)/);
  assert.doesNotMatch(mensaje.html, /<Martillo & clavos>/);
  await assert.rejects(
    enviarAlertaStock(
      { para, stockBajo: [], agotados: [] },
      async () => ({ accepted: [para[0]], rejected: [para[1]] })
    ),
    /No se pudo entregar la alerta a todos los administradores activos/
  );
});

test('protege el endpoint con CRON_SECRET y conserva el formato de respuesta', async () => {
  const ruta = tareasRoutes.stack.find((capa) => capa.route?.path === '/stock-bajo').route;
  const verificarCron = ruta.stack[0].handle;
  const manejarRuta = ruta.stack[1].handle;
  const resNoAutorizada = crearRespuesta();

  await conVariables({ CRON_SECRET: 'secreto-prueba', ENVIAR_ALERTAS_STOCK: 'false' }, async () => {
    verificarCron({ get: () => 'Bearer incorrecto' }, resNoAutorizada, assert.fail);
    assert.equal(resNoAutorizada.statusCode, 401);

    await conConsulta(async () => ({ rows: [] }), async () => {
      const res = crearRespuesta();
      let autorizado = false;
      verificarCron({ get: () => 'Bearer secreto-prueba' }, res, () => {
        autorizado = true;
      });
      assert.equal(autorizado, true);
      await manejarRuta({}, res);
      assert.equal(res.statusCode, 200);
      assert.deepEqual(res.cuerpo, {
        data: { stockBajo: 0, agotados: 0, correoEnviado: false },
      });
    });
  });
});

test('programa la revisión local a las 7:00 y Vercel a las 12:00 UTC una vez al día', async () => {
  let llamada;
  cron.schedule = (...argumentos) => {
    llamada = argumentos;
    return { stop() {} };
  };

  programarValidacionStockBajo();
  assert.equal(llamada[0], '0 7 * * *');
  assert.deepEqual(llamada[2], { timezone: 'America/Bogota' });

  const vercel = JSON.parse(await readFile(new URL('../../vercel.json', import.meta.url), 'utf8'));
  assert.deepEqual(vercel.crons, [
    { path: '/api/tareas/stock-bajo', schedule: '0 12 * * *' },
  ]);
});
