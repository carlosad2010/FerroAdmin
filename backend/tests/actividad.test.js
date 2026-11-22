import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { pool } from '../config/db.js';
import { listarActividad as listarActividadController } from '../controllers/actividad.js';
import { listarActividad, registrarActividad } from '../services/actividad.js';

const queryOriginal = pool.query;

const conConsulta = async (consulta, ejecutar) => {
  pool.query = consulta;
  try {
    return await ejecutar();
  } finally {
    pool.query = queryOriginal;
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
  await pool.end();
});

test('GET actividad valida los límites, usa 5 por defecto y acepta ambos extremos', async () => {
  const valores = [];
  const consulta = async (_sql, parametros) => {
    valores.push(parametros[0]);
    return { rows: [] };
  };

  await conConsulta(consulta, async () => {
    for (const [query, esperado] of [
      [{}, 5],
      [{ limite: '1' }, 1],
      [{ limite: '50' }, 50],
    ]) {
      const req = { query };
      const res = crearRespuesta();
      await listarActividadController(req, res, assert.fail);
      assert.equal(res.statusCode, 200);
      assert.deepEqual(res.cuerpo, { data: [] });
      assert.equal(valores.at(-1), esperado);
    }

    for (const limite of ['0', '51', '1.5', 'abc', ['2', '3']]) {
      const req = { query: { limite } };
      const res = crearRespuesta();
      const cantidadConsultas = valores.length;
      await listarActividadController(req, res, assert.fail);
      assert.equal(res.statusCode, 400);
      assert.equal(res.cuerpo.error.codigo, 'VALIDACION');
      assert.equal(valores.length, cantidadConsultas);
    }
  });
});

test('el listado ordena establemente y convierte la fila a Actividad', async () => {
  const creadoEn = new Date('2026-11-21T15:30:00.000Z');
  const filas = [
    {
      id: 120,
      tipo: 'venta_registrada',
      descripcion: 'Venta V-000031 por $80.352',
      usuario_id: 7,
      usuario_nombre: 'Ana Gómez',
      creado_en: creadoEn,
    },
    {
      id: 119,
      tipo: 'producto_creado',
      descripcion: 'Producto creado',
      usuario_id: null,
      usuario_nombre: null,
      creado_en: creadoEn,
    },
  ];

  const resultado = await conConsulta(async (sql, valores) => {
    assert.match(sql, /ORDER BY a\.creado_en DESC, a\.id DESC/);
    assert.deepEqual(valores, [2]);
    return { rows: filas };
  }, () => listarActividad(2));

  assert.deepEqual(resultado, [
    {
      id: 120,
      tipo: 'venta_registrada',
      descripcion: 'Venta V-000031 por $80.352',
      usuario: { id: 7, nombre: 'Ana Gómez' },
      creadoEn,
    },
    {
      id: 119,
      tipo: 'producto_creado',
      descripcion: 'Producto creado',
      usuario: null,
      creadoEn,
    },
  ]);
});

test('registrarActividad acepta un cliente transaccional y limita los tipos', async () => {
  const creadoEn = new Date('2026-11-21T15:30:00.000Z');
  let llamada;
  const cliente = {
    async query(sql, valores) {
      llamada = { sql, valores };
      return {
        rows: [{
          id: 120,
          tipo: 'venta_registrada',
          descripcion: 'Venta V-000031 por $80.352',
          usuario_id: 7,
          usuario_nombre: 'Ana Gómez',
          creado_en: creadoEn,
        }],
      };
    },
  };

  const actividad = await registrarActividad({
    usuarioId: 7,
    tipo: 'venta_registrada',
    descripcion: 'Venta V-000031 por $80.352',
  }, cliente);

  assert.deepEqual(llamada.valores, [7, 'venta_registrada', 'Venta V-000031 por $80.352']);
  assert.match(llamada.sql, /INSERT INTO actividad/);
  assert.equal(actividad.usuario.nombre, 'Ana Gómez');
  assert.equal(actividad.creadoEn, creadoEn);
  await assert.rejects(
    registrarActividad({ usuarioId: 7, tipo: 'tipo_invalido', descripcion: 'Evento' }, cliente),
    TypeError
  );
});
