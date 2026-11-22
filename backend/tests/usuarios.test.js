import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { pool } from '../config/db.js';
import {
  cambiarEstado,
  listarUsuarios as listarUsuariosController,
} from '../controllers/usuarios.js';
import {
  cambiarEstadoUsuario,
  cambiarRolUsuario,
  ErrorApi,
  listarUsuarios,
  resolverSolicitudAdmin,
} from '../services/usuarios.js';

const queryOriginal = pool.query;
const connectOriginal = pool.connect;

const conConsulta = async (consulta, ejecutar) => {
  pool.query = consulta;
  try {
    return await ejecutar();
  } finally {
    pool.query = queryOriginal;
  }
};

const conConexion = async (cliente, ejecutar) => {
  pool.connect = async () => cliente;
  try {
    return await ejecutar();
  } finally {
    pool.connect = connectOriginal;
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

const nuevoUsuario = (datos) => ({
  id: datos.id,
  nombre: datos.nombre,
  email: datos.email,
  rol: datos.rol ?? 'empleado',
  solicitud_admin: datos.solicitud_admin ?? null,
  activo: datos.activo ?? true,
  creado_en: new Date('2026-11-06T15:30:00.000Z'),
});

const filaUsuario = (usuario) => ({
  id: usuario.id,
  nombre: usuario.nombre,
  email: usuario.email,
  rol: usuario.rol,
  solicitudAdmin: usuario.solicitud_admin,
  activo: usuario.activo,
  creadoEn: usuario.creado_en,
});

const crearClienteFalso = (usuariosIniciales, { fallarActividad = false } = {}) => {
  const usuarios = new Map(usuariosIniciales.map((usuario) => [usuario.id, { ...usuario }]));
  const actividad = [];
  const consultas = [];
  let copiaTransaccion;

  const cliente = {
    async query(sql, valores = []) {
      const consulta = sql.replace(/\s+/g, ' ').trim();
      consultas.push({ consulta, valores });

      if (consulta === 'BEGIN') {
        copiaTransaccion = {
          usuarios: new Map([...usuarios].map(([id, usuario]) => [id, { ...usuario }])),
          actividad: [...actividad],
        };
        return { rows: [] };
      }
      if (consulta === 'COMMIT') {
        copiaTransaccion = null;
        return { rows: [] };
      }
      if (consulta === 'ROLLBACK') {
        usuarios.clear();
        for (const [id, usuario] of copiaTransaccion?.usuarios ?? []) usuarios.set(id, usuario);
        actividad.length = 0;
        actividad.push(...(copiaTransaccion?.actividad ?? []));
        copiaTransaccion = null;
        return { rows: [] };
      }
      if (consulta.startsWith('SELECT id FROM usuarios WHERE rol =')) {
        return {
          rows: [...usuarios.values()]
            .filter((usuario) => usuario.rol === 'administrador' && usuario.activo)
            .sort((a, b) => a.id - b.id)
            .map(({ id }) => ({ id })),
        };
      }
      if (consulta.includes('FROM usuarios WHERE id = $1 FOR UPDATE')) {
        const usuario = usuarios.get(valores[0]);
        return { rows: usuario ? [filaUsuario(usuario)] : [] };
      }
      if (consulta.startsWith('UPDATE usuarios')) {
        const usuario = usuarios.get(valores[0]);
        if (!usuario) return { rows: [] };

        if (consulta.includes('SET rol = $2, solicitud_admin = $3')) {
          usuario.rol = valores[1];
          usuario.solicitud_admin = valores[2];
        } else if (consulta.includes('SET rol = $2')) {
          usuario.rol = valores[1];
        } else if (consulta.includes('SET activo = $2')) {
          usuario.activo = valores[1];
        } else {
          throw new Error(`Consulta UPDATE de prueba desconocida: ${consulta}`);
        }
        return { rows: [filaUsuario(usuario)] };
      }
      if (consulta.includes('INSERT INTO actividad')) {
        if (fallarActividad) throw new Error('Fallo simulado al registrar actividad');
        const [usuarioId, tipo, descripcion] = valores;
        const actor = usuarios.get(usuarioId);
        const fila = {
          id: actividad.length + 1,
          tipo,
          descripcion,
          usuario_id: usuarioId,
          usuario_nombre: actor?.nombre ?? null,
          creado_en: new Date('2026-11-22T00:00:00.000Z'),
        };
        actividad.push(fila);
        return { rows: [fila] };
      }

      throw new Error(`Consulta de prueba desconocida: ${consulta}`);
    },
    release() {},
  };

  return { cliente, usuarios, actividad, consultas };
};

after(async () => {
  pool.query = queryOriginal;
  pool.connect = connectOriginal;
  await pool.end();
});

test('el listado filtra, pagina y nunca devuelve hashes o permisos', async () => {
  const llamadas = [];
  const fila = {
    id: 7,
    nombre: 'Ana Gómez',
    email: 'ana@ejemplo.com',
    rol: 'empleado',
    solicitudAdmin: 'pendiente',
    activo: false,
    creadoEn: new Date('2026-11-06T15:30:00.000Z'),
    password_hash: 'no debe salir',
  };

  const resultado = await conConsulta(async (sql, valores) => {
    llamadas.push({ sql, valores });
    return sql.includes('COUNT(*)')
      ? { rows: [{ total: 1 }] }
      : { rows: [fila] };
  }, () => listarUsuarios({
    buscar: 'Ana%_',
    rol: 'empleado',
    activo: false,
    solicitud: 'pendiente',
    pagina: 2,
    limite: 10,
  }));

  assert.deepEqual(llamadas[0].valores, ['%Ana\\%\\_%', 'empleado', false, 'pendiente']);
  assert.deepEqual(llamadas[1].valores, ['%Ana\\%\\_%', 'empleado', false, 'pendiente', 10, 10]);
  assert.match(llamadas[1].sql, /ORDER BY creado_en DESC, id DESC/);
  assert.doesNotMatch(llamadas[1].sql, /password_hash/);
  assert.deepEqual(resultado.meta, { total: 1, pagina: 2, limite: 10, totalPaginas: 1 });
  assert.deepEqual(resultado.data[0], {
    id: 7,
    nombre: 'Ana Gómez',
    email: 'ana@ejemplo.com',
    rol: 'empleado',
    solicitudAdmin: 'pendiente',
    activo: false,
    creadoEn: fila.creadoEn,
  });
  assert.equal(Object.hasOwn(resultado.data[0], 'permisos'), false);
});

test('el controlador rechaza filtros y estados mal formados antes de consultar', async () => {
  let consultas = 0;
  const consulta = async (sql) => {
    consultas += 1;
    return sql.includes('COUNT(*)') ? { rows: [{ total: 0 }] } : { rows: [] };
  };

  await conConsulta(consulta, async () => {
    const lista = crearRespuesta();
    await listarUsuariosController({ query: { activo: 'no' } }, lista, assert.fail);
    assert.equal(lista.statusCode, 400);
    assert.equal(lista.cuerpo.error.detalles[0].campo, 'activo');

    const buscarLargo = crearRespuesta();
    await listarUsuariosController({
      query: { buscar: 'x'.repeat(151) },
    }, buscarLargo, assert.fail);
    assert.equal(buscarLargo.statusCode, 400);
    assert.equal(buscarLargo.cuerpo.error.detalles[0].campo, 'buscar');

    const estado = crearRespuesta();
    await cambiarEstado({
      params: { id: '1' },
      body: { activo: 'false' },
      usuario: { id: 2 },
    }, estado, assert.fail);
    assert.equal(estado.statusCode, 400);
    assert.equal(estado.cuerpo.error.detalles[0].campo, 'activo');
  });

  assert.equal(consultas, 0);
});

test('el controlador acepta una búsqueda de hasta 150 caracteres', async () => {
  const valores = [];
  const consulta = async (sql, parametros) => {
    valores.push(parametros);
    return sql.includes('COUNT(*)') ? { rows: [{ total: 0 }] } : { rows: [] };
  };
  const res = crearRespuesta();

  await conConsulta(consulta, () => listarUsuariosController({
    query: { buscar: 'x'.repeat(150) },
  }, res, assert.fail));

  assert.equal(res.statusCode, 200);
  assert.deepEqual(valores[0], [`%${'x'.repeat(150)}%`]);
});

test('cambiar rol registra actividad en la misma transacción', async () => {
  const falso = crearClienteFalso([
    nuevoUsuario({ id: 1, nombre: 'Ana', email: 'ana@ejemplo.com', rol: 'administrador' }),
    nuevoUsuario({ id: 2, nombre: 'Luis', email: 'luis@ejemplo.com' }),
  ]);

  const resultado = await conConexion(falso.cliente, () =>
    cambiarRolUsuario({ id: 2, rol: 'administrador', actorId: 1 })
  );

  assert.equal(resultado.rol, 'administrador');
  assert.equal(falso.actividad.length, 1);
  assert.equal(falso.actividad[0].tipo, 'usuario_rol_cambiado');
  assert.ok(falso.consultas.some(({ consulta }) => consulta === 'COMMIT'));
  assert.ok(falso.consultas.some(({ consulta }) => consulta.includes('FOR UPDATE')));
});

test('protege al administrador activo de quitarse el rol o inactivarse', async () => {
  const crearFalso = () => crearClienteFalso([
    nuevoUsuario({ id: 1, nombre: 'Ana', email: 'ana@ejemplo.com', rol: 'administrador' }),
  ]);

  const falsoRol = crearFalso();
  await assert.rejects(
    conConexion(falsoRol.cliente, () =>
      cambiarRolUsuario({ id: 1, rol: 'empleado', actorId: 1 })
    ),
    (error) => error instanceof ErrorApi && error.codigo === 'CONFLICTO'
  );
  assert.equal(falsoRol.usuarios.get(1).rol, 'administrador');
  assert.equal(falsoRol.actividad.length, 0);

  const falsoEstado = crearFalso();
  await assert.rejects(
    conConexion(falsoEstado.cliente, () =>
      cambiarEstadoUsuario({ id: 1, activo: false, actorId: 1 })
    ),
    (error) => error instanceof ErrorApi && error.codigo === 'CONFLICTO'
  );
  assert.equal(falsoEstado.usuarios.get(1).activo, true);
  assert.equal(falsoEstado.actividad.length, 0);
});

test('solo resuelve solicitudes pendientes y registra la decisión', async () => {
  const falso = crearClienteFalso([
    nuevoUsuario({ id: 1, nombre: 'Ana', email: 'ana@ejemplo.com', rol: 'administrador' }),
    nuevoUsuario({
      id: 2,
      nombre: 'Luis',
      email: 'luis@ejemplo.com',
      solicitud_admin: 'pendiente',
    }),
  ]);

  const resultado = await conConexion(falso.cliente, () =>
    resolverSolicitudAdmin({ id: 2, accion: 'aprobar', actorId: 1 })
  );
  assert.equal(resultado.rol, 'administrador');
  assert.equal(resultado.solicitudAdmin, 'aprobada');
  assert.equal(falso.actividad[0].tipo, 'solicitud_admin');

  await assert.rejects(
    conConexion(falso.cliente, () =>
      resolverSolicitudAdmin({ id: 2, accion: 'rechazar', actorId: 1 })
    ),
    (error) => error instanceof ErrorApi && error.codigo === 'TRANSICION_INVALIDA'
  );
  assert.equal(falso.actividad.length, 1);
});

test('revierte el cambio si no puede registrar la actividad', async () => {
  const falso = crearClienteFalso([
    nuevoUsuario({ id: 1, nombre: 'Ana', email: 'ana@ejemplo.com', rol: 'administrador' }),
    nuevoUsuario({ id: 2, nombre: 'Luis', email: 'luis@ejemplo.com' }),
  ], { fallarActividad: true });

  await assert.rejects(
    conConexion(falso.cliente, () =>
      cambiarRolUsuario({ id: 2, rol: 'administrador', actorId: 1 })
    ),
    /Fallo simulado al registrar actividad/
  );

  assert.equal(falso.usuarios.get(2).rol, 'empleado');
  assert.equal(falso.actividad.length, 0);
  assert.ok(falso.consultas.some(({ consulta }) => consulta === 'ROLLBACK'));
});
