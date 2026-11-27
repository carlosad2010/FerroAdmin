import { pool } from '../config/db.js';
import { registrarActividad } from './actividad.js';
import { ErrorApi } from './productos.js';
import { enviarPedidoProveedor } from './correo.js';

// Pedidos a proveedores (T50, CONTRATO_API.md §5.12 y §6.1). No conoce req ni res:
// recibe datos ya validados y devuelve objetos del contrato (§5.1).
// Un pedido NO suma stock: el inventario sube con los ingresos de mercancía (T65).

const pedidoNoEncontrado = () => new ErrorApi(404, 'NO_ENCONTRADO', 'El pedido no existe');

const errorCampo = (campo, mensaje) =>
  new ErrorApi(400, 'VALIDACION', 'Hay campos con errores', [{ campo, mensaje }]);

// Un % o _ escrito por el usuario no debe actuar como comodín del LIKE.
const escaparLike = (texto) => texto.replace(/[\\%_]/g, '\\$&');

// Ejecuta `trabajo` dentro de una transacción: o se guarda todo, o no se guarda nada.
const enTransaccion = async (trabajo) => {
  const cliente = await pool.connect();
  try {
    await cliente.query('BEGIN');
    const resultado = await trabajo(cliente);
    await cliente.query('COMMIT');
    return resultado;
  } catch (error) {
    await cliente.query('ROLLBACK');
    throw error;
  } finally {
    cliente.release();
  }
};

// ---------- Lectura ----------

const COLUMNAS = `
  p.id, p.numero, p.estado, p.notas, p.correo_enviado, p.enviado_en, p.creado_en, p.actualizado_en,
  pr.id AS proveedor_id, pr.correo AS proveedor_correo,
  COALESCE(pr.razon_social, pr.nombres || ' ' || pr.apellidos) AS proveedor_nombre,
  u.id AS creador_id, u.nombre AS creador_nombre
`;

const DESDE = `
  FROM pedidos p
  JOIN proveedores pr ON pr.id = p.proveedor_id
  JOIN usuarios u ON u.id = p.usuario_id
`;

// Las líneas de varios pedidos en una sola consulta. Lo recibido NO se guarda: se calcula
// con los ingresos que no están anulados.
const leerLineas = async (consulta, pedidoIds) => {
  const { rows } = await consulta.query(
    `SELECT d.pedido_id, d.producto_id, pr.nombre, d.cantidad,
            COALESCE(rec.recibido, 0)::int AS recibido
     FROM pedidos_detalle d
     JOIN productos pr ON pr.id = d.producto_id
     LEFT JOIN (
       SELECT i.pedido_id, idt.producto_id, SUM(idt.cantidad_recibida) AS recibido
       FROM ingresos i
       JOIN ingresos_detalle idt ON idt.ingreso_id = i.id
       WHERE i.estado = 'registrado' AND i.pedido_id = ANY($1::int[])
       GROUP BY i.pedido_id, idt.producto_id
     ) rec ON rec.pedido_id = d.pedido_id AND rec.producto_id = d.producto_id
     WHERE d.pedido_id = ANY($1::int[])
     ORDER BY d.id`,
    [pedidoIds]
  );
  const porPedido = new Map(pedidoIds.map((id) => [id, []]));
  for (const fila of rows) {
    porPedido.get(fila.pedido_id).push({
      productoId: fila.producto_id,
      nombre: fila.nombre,
      cantidad: fila.cantidad,
      cantidadRecibida: fila.recibido,
      pendiente: Math.max(fila.cantidad - fila.recibido, 0),
    });
  }
  return porPedido;
};

// Fila de la BD (+ sus líneas) -> objeto Pedido del contrato (§5.1).
const aPedido = (fila, lineas) => ({
  id: fila.id,
  numero: fila.numero,
  proveedor: { id: fila.proveedor_id, nombre: fila.proveedor_nombre, correo: fila.proveedor_correo },
  estado: fila.estado,
  notas: fila.notas,
  lineas: fila.estado === 'recibido' ? lineas.map((l) => ({ ...l, pendiente: 0 })) : lineas, // al cerrar se descarta lo pendiente
  correoEnviado: fila.correo_enviado,
  creadoPor: { id: fila.creador_id, nombre: fila.creador_nombre },
  enviadoEn: fila.enviado_en,
  creadoEn: fila.creado_en,
  actualizadoEn: fila.actualizado_en,
});

/** GET /api/pedidos. `buscar` mira el número; `desde` y `hasta` van en hora de Colombia. */
export const listarPedidos = async ({ estado, proveedorId, desde, hasta, buscar, pagina, limite }) => {
  const condiciones = [];
  const valores = [];
  const agregar = (sql, valor) => {
    valores.push(valor);
    condiciones.push(sql.replace('?', `$${valores.length}`));
  };

  if (estado !== undefined) agregar('p.estado = ?', estado);
  if (proveedorId !== undefined) agregar('p.proveedor_id = ?', proveedorId);
  if (desde !== undefined) agregar(`(p.creado_en AT TIME ZONE 'America/Bogota')::date >= ?::date`, desde);
  if (hasta !== undefined) agregar(`(p.creado_en AT TIME ZONE 'America/Bogota')::date <= ?::date`, hasta);
  if (buscar) agregar(`p.numero ILIKE ? ESCAPE '\\'`, `%${escaparLike(buscar)}%`);

  const where = condiciones.length ? `WHERE ${condiciones.join(' AND ')}` : '';

  const conteo = await pool.query(`SELECT COUNT(*)::int AS total ${DESDE} ${where}`, valores);
  const total = conteo.rows[0].total;

  const resultado = await pool.query(
    `SELECT ${COLUMNAS} ${DESDE} ${where}
     ORDER BY p.creado_en DESC, p.id DESC
     LIMIT $${valores.length + 1} OFFSET $${valores.length + 2}`,
    [...valores, limite, (pagina - 1) * limite]
  );

  const lineas = await leerLineas(pool, resultado.rows.map((f) => f.id));
  return {
    data: resultado.rows.map((fila) => aPedido(fila, lineas.get(fila.id))),
    meta: { total, pagina, limite, totalPaginas: Math.ceil(total / limite) },
  };
};

/** GET /api/pedidos/:id. `consulta` permite leerlo dentro de una transacción. */
export const obtenerPedido = async (id, consulta = pool) => {
  const resultado = await consulta.query(`SELECT ${COLUMNAS} ${DESDE} WHERE p.id = $1`, [id]);
  if (resultado.rows.length === 0) throw pedidoNoEncontrado();
  const lineas = await leerLineas(consulta, [id]);
  return aPedido(resultado.rows[0], lineas.get(id));
};

// ---------- Crear y editar un borrador ----------

// Comprueba que el proveedor y los productos existan y estén activos.
const validarReferencias = async (cliente, { proveedorId, items }) => {
  const proveedor = await cliente.query(
    `SELECT activo, COALESCE(razon_social, nombres || ' ' || apellidos) AS nombre
     FROM proveedores WHERE id = $1`,
    [proveedorId]
  );
  if (proveedor.rows.length === 0) throw new ErrorApi(404, 'NO_ENCONTRADO', 'El proveedor no existe');
  if (!proveedor.rows[0].activo) throw errorCampo('proveedorId', 'El proveedor está inactivo');

  const ids = items.map((item) => item.productoId);
  const productos = await cliente.query('SELECT id, nombre, activo FROM productos WHERE id = ANY($1::int[])', [ids]);
  const porId = new Map(productos.rows.map((p) => [p.id, p]));
  items.forEach((item, i) => {
    const producto = porId.get(item.productoId);
    if (!producto) throw new ErrorApi(404, 'NO_ENCONTRADO', `El producto ${item.productoId} no existe`);
    if (!producto.activo) throw errorCampo(`items[${i}].productoId`, `El producto "${producto.nombre}" está inactivo`);
  });

  return { nombreProveedor: proveedor.rows[0].nombre };
};

const guardarLineas = (cliente, pedidoId, items) =>
  cliente.query(
    `INSERT INTO pedidos_detalle (pedido_id, producto_id, cantidad)
     SELECT $1, producto_id, cantidad FROM unnest($2::int[], $3::int[]) AS t(producto_id, cantidad)`,
    [pedidoId, items.map((i) => i.productoId), items.map((i) => i.cantidad)]
  );

/** POST /api/pedidos. Nace como borrador, con número P-000001. */
export const crearPedido = async ({ proveedorId, notas, items }, { usuarioId }) =>
  enTransaccion(async (cliente) => {
    const { nombreProveedor } = await validarReferencias(cliente, { proveedorId, items });

    const creado = await cliente.query(
      `INSERT INTO pedidos (proveedor_id, usuario_id, notas) VALUES ($1, $2, $3) RETURNING id, numero`,
      [proveedorId, usuarioId, notas]
    );
    const { id, numero } = creado.rows[0];
    await guardarLineas(cliente, id, items);

    await registrarActividad(
      { usuarioId, tipo: 'pedido_creado', descripcion: `Creó el pedido ${numero} para ${nombreProveedor}.` },
      cliente
    );
    return obtenerPedido(id, cliente);
  });

/** PUT /api/pedidos/:id. Reemplaza proveedor, notas y líneas. Solo un borrador se puede editar. */
export const actualizarPedido = async (id, { proveedorId, notas, items }) =>
  enTransaccion(async (cliente) => {
    // FOR UPDATE: nadie más puede cambiar este pedido (por ejemplo, enviarlo) mientras lo editamos.
    const actual = await cliente.query('SELECT estado FROM pedidos WHERE id = $1 FOR UPDATE', [id]);
    if (actual.rows.length === 0) throw pedidoNoEncontrado();
    if (actual.rows[0].estado !== 'borrador') {
      throw new ErrorApi(409, 'TRANSICION_INVALIDA', 'Solo se puede editar un pedido en borrador');
    }

    await validarReferencias(cliente, { proveedorId, items });

    await cliente.query(
      'UPDATE pedidos SET proveedor_id = $1, notas = $2, actualizado_en = now() WHERE id = $3',
      [proveedorId, notas, id]
    );
    await cliente.query('DELETE FROM pedidos_detalle WHERE pedido_id = $1', [id]);
    await guardarLineas(cliente, id, items);

    return obtenerPedido(id, cliente);
  });

// ---------- Cambios de estado ----------

const transicionInvalida = (mensaje) => new ErrorApi(409, 'TRANSICION_INVALIDA', mensaje);

// Bloquea el pedido (FOR UPDATE) y lo lee: mientras dura la transacción nadie más puede cambiarlo.
const bloquearPedido = async (cliente, id) => {
  const resultado = await cliente.query(
    `SELECT p.numero, p.estado, p.correo_enviado, pr.activo AS proveedor_activo
     FROM pedidos p
     JOIN proveedores pr ON pr.id = p.proveedor_id
     WHERE p.id = $1
     FOR UPDATE OF p`,
    [id]
  );
  if (resultado.rows.length === 0) throw pedidoNoEncontrado();
  return resultado.rows[0];
};

/**
 * POST /api/pedidos/:id/enviar. Pasa de borrador a enviado y manda el correo al proveedor.
 * Si el correo falla, el pedido queda enviado con correoEnviado = false y se puede reenviar
 * llamando de nuevo mientras siga en false. `enviarCorreoPedido` se puede cambiar en las pruebas.
 */
export const enviarPedido = async (id, { usuarioId }, { enviarCorreoPedido = enviarPedidoProveedor } = {}) => {
  await enTransaccion(async (cliente) => {
    const pedido = await bloquearPedido(cliente, id);

    if (pedido.estado === 'borrador') {
      if (!pedido.proveedor_activo) throw errorCampo('proveedorId', 'El proveedor está inactivo');
      await cliente.query(
        `UPDATE pedidos SET estado = 'enviado', enviado_en = now(), correo_enviado = false, actualizado_en = now()
         WHERE id = $1`,
        [id]
      );
      await registrarActividad(
        { usuarioId, tipo: 'pedido_enviado', descripcion: `Envió el pedido ${pedido.numero} al proveedor.` },
        cliente
      );
      return;
    }
    // Reenvío: el pedido ya salió, pero el correo no.
    if (pedido.estado === 'enviado' && pedido.correo_enviado === false) return;

    throw transicionInvalida(
      pedido.estado === 'enviado'
        ? 'El correo de este pedido ya se envió'
        : 'Solo se puede enviar un pedido en borrador'
    );
  });

  // El correo se manda FUERA de la transacción: así el pedido no queda bloqueado esperando al servidor de correo.
  const pedido = await obtenerPedido(id);
  try {
    await enviarCorreoPedido({ pedido });
    await pool.query('UPDATE pedidos SET correo_enviado = true, actualizado_en = now() WHERE id = $1', [id]);
  } catch (error) {
    console.error(`[Pedido ${pedido.numero}] No se pudo enviar el correo al proveedor:`, error.message);
  }
  return obtenerPedido(id);
};

/** POST /api/pedidos/:id/cancelar. Un borrador, o un enviado que todavía no tenga ingresos. */
export const cancelarPedido = async (id, { usuarioId }) =>
  enTransaccion(async (cliente) => {
    const pedido = await bloquearPedido(cliente, id);

    if (pedido.estado === 'enviado') {
      const ingresos = await cliente.query(
        `SELECT 1 FROM ingresos WHERE pedido_id = $1 AND estado = 'registrado' LIMIT 1`,
        [id]
      );
      if (ingresos.rows.length > 0) throw transicionInvalida('No se puede cancelar: el pedido ya tiene ingresos registrados');
    } else if (pedido.estado !== 'borrador') {
      throw transicionInvalida('Solo se puede cancelar un pedido en borrador o enviado');
    }

    await cliente.query(`UPDATE pedidos SET estado = 'cancelado', actualizado_en = now() WHERE id = $1`, [id]);
    await registrarActividad(
      { usuarioId, tipo: 'pedido_cancelado', descripcion: `Canceló el pedido ${pedido.numero}.` },
      cliente
    );
    return obtenerPedido(id, cliente);
  });

/** POST /api/pedidos/:id/cerrar. Un pedido recibido parcial se cierra como recibido, descartando lo pendiente. */
export const cerrarPedido = async (id, { usuarioId }) =>
  enTransaccion(async (cliente) => {
    const pedido = await bloquearPedido(cliente, id);
    if (pedido.estado !== 'recibido_parcial') {
      throw transicionInvalida('Solo se puede cerrar un pedido recibido parcial');
    }

    await cliente.query(`UPDATE pedidos SET estado = 'recibido', actualizado_en = now() WHERE id = $1`, [id]);
    await registrarActividad(
      { usuarioId, tipo: 'pedido_cerrado', descripcion: `Cerró el pedido ${pedido.numero} con lo recibido.` },
      cliente
    );
    return obtenerPedido(id, cliente);
  });
