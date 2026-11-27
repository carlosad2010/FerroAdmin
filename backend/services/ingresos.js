import { pool } from '../config/db.js';
import { registrarActividad } from './actividad.js';
import { ErrorApi } from './productos.js';

// Ingresos de mercancía (T65, CONTRATO_API.md §5.13 y §6.1). No conoce req ni res:
// recibe datos ya validados y devuelve objetos del contrato (§5.1).
// Un ingreso es el documento que SUMA al inventario lo que llegó de un pedido.

const ingresoNoEncontrado = () => new ErrorApi(404, 'NO_ENCONTRADO', 'El ingreso no existe');

const transicionInvalida = (mensaje) => new ErrorApi(409, 'TRANSICION_INVALIDA', mensaje);

const errorValidacion = (detalles) =>
  new ErrorApi(400, 'VALIDACION', 'Hay campos con errores', detalles);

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
  i.id, i.numero, i.remision, i.observaciones, i.estado, i.creado_en, i.anulado_en, i.motivo_anulacion,
  pe.id AS pedido_id, pe.numero AS pedido_numero,
  pr.id AS proveedor_id, COALESCE(pr.razon_social, pr.nombres || ' ' || pr.apellidos) AS proveedor_nombre,
  ur.id AS recibido_id, ur.nombre AS recibido_nombre,
  ua.id AS anulador_id, ua.nombre AS anulador_nombre
`;

const DESDE = `
  FROM ingresos i
  JOIN pedidos pe ON pe.id = i.pedido_id
  JOIN proveedores pr ON pr.id = i.proveedor_id
  JOIN usuarios ur ON ur.id = i.usuario_id
  LEFT JOIN usuarios ua ON ua.id = i.anulado_por
`;

// Fila de la BD -> objeto Ingreso del contrato (§5.1). Sin `lineas` es el encabezado del listado.
const aIngreso = (fila, lineas) => ({
  id: fila.id,
  numero: fila.numero,
  pedido: { id: fila.pedido_id, numero: fila.pedido_numero },
  proveedor: { id: fila.proveedor_id, nombre: fila.proveedor_nombre },
  recibidoPor: { id: fila.recibido_id, nombre: fila.recibido_nombre },
  remision: fila.remision,
  observaciones: fila.observaciones,
  estado: fila.estado,
  ...(lineas ? { lineas } : {}),
  creadoEn: fila.creado_en,
  anulacion: fila.estado === 'anulado'
    ? { por: { id: fila.anulador_id, nombre: fila.anulador_nombre }, en: fila.anulado_en, motivo: fila.motivo_anulacion }
    : null,
});

const leerLineas = async (consulta, ingresoId) => {
  const { rows } = await consulta.query(
    `SELECT producto_id, nombre, cantidad_pedida, pendiente_antes, cantidad_recibida
     FROM ingresos_detalle WHERE ingreso_id = $1 ORDER BY id`,
    [ingresoId]
  );
  return rows.map((fila) => ({
    productoId: fila.producto_id,
    nombre: fila.nombre,
    cantidadPedida: fila.cantidad_pedida,
    pendienteAntes: fila.pendiente_antes,
    cantidadRecibida: fila.cantidad_recibida,
  }));
};

/** GET /api/ingresos. Del más reciente al más antiguo; `desde` y `hasta` van en hora de Colombia. */
export const listarIngresos = async ({ pedidoId, proveedorId, estado, desde, hasta, pagina, limite }) => {
  const condiciones = [];
  const valores = [];
  const agregar = (sql, valor) => {
    valores.push(valor);
    condiciones.push(sql.replace('?', `$${valores.length}`));
  };

  if (pedidoId !== undefined) agregar('i.pedido_id = ?', pedidoId);
  if (proveedorId !== undefined) agregar('i.proveedor_id = ?', proveedorId);
  if (estado !== undefined) agregar('i.estado = ?', estado);
  if (desde !== undefined) agregar(`(i.creado_en AT TIME ZONE 'America/Bogota')::date >= ?::date`, desde);
  if (hasta !== undefined) agregar(`(i.creado_en AT TIME ZONE 'America/Bogota')::date <= ?::date`, hasta);

  const where = condiciones.length ? `WHERE ${condiciones.join(' AND ')}` : '';

  const conteo = await pool.query(`SELECT COUNT(*)::int AS total ${DESDE} ${where}`, valores);
  const total = conteo.rows[0].total;

  const resultado = await pool.query(
    `SELECT ${COLUMNAS} ${DESDE} ${where}
     ORDER BY i.creado_en DESC, i.id DESC
     LIMIT $${valores.length + 1} OFFSET $${valores.length + 2}`,
    [...valores, limite, (pagina - 1) * limite]
  );

  return {
    data: resultado.rows.map((fila) => aIngreso(fila)),
    meta: { total, pagina, limite, totalPaginas: Math.ceil(total / limite) },
  };
};

/** GET /api/ingresos/:id. El documento completo, con sus líneas. */
export const obtenerIngreso = async (id, consulta = pool) => {
  const resultado = await consulta.query(`SELECT ${COLUMNAS} ${DESDE} WHERE i.id = $1`, [id]);
  if (resultado.rows.length === 0) throw ingresoNoEncontrado();
  return aIngreso(resultado.rows[0], await leerLineas(consulta, id));
};

// ---------- Apoyos de escritura ----------

// Por cada producto del pedido: lo pedido, lo ya recibido (ingresos NO anulados) y lo que falta.
const leerPendientes = async (cliente, pedidoId) => {
  const { rows } = await cliente.query(
    `SELECT d.producto_id, pr.nombre, d.cantidad, COALESCE(rec.recibido, 0)::int AS recibido
     FROM pedidos_detalle d
     JOIN productos pr ON pr.id = d.producto_id
     LEFT JOIN (
       SELECT idt.producto_id, SUM(idt.cantidad_recibida) AS recibido
       FROM ingresos i
       JOIN ingresos_detalle idt ON idt.ingreso_id = i.id
       WHERE i.pedido_id = $1 AND i.estado = 'registrado'
       GROUP BY idt.producto_id
     ) rec ON rec.producto_id = d.producto_id
     WHERE d.pedido_id = $1`,
    [pedidoId]
  );
  return new Map(
    rows.map((f) => [f.producto_id, { nombre: f.nombre, cantidad: f.cantidad, recibido: f.recibido, pendiente: Math.max(f.cantidad - f.recibido, 0) }])
  );
};

// Deja el estado del pedido según lo que quede recibido (§6.1): nada -> enviado,
// todo -> recibido, algo -> recibido_parcial. Si estaba cerrado con lo recibido, se reabre.
const recalcularEstadoPedido = async (cliente, pedidoId) => {
  const pendientes = await leerPendientes(cliente, pedidoId);
  const lineas = [...pendientes.values()];
  const algoRecibido = lineas.some((l) => l.recibido > 0);
  const todoRecibido = lineas.every((l) => l.recibido >= l.cantidad);
  const estado = !algoRecibido ? 'enviado' : todoRecibido ? 'recibido' : 'recibido_parcial';
  await cliente.query(
    `UPDATE pedidos SET estado = $1, actualizado_en = now()
     WHERE id = $2 AND estado IN ('enviado', 'recibido_parcial', 'recibido')`,
    [estado, pedidoId]
  );
};

// Bloquea los productos (en orden de id, para que dos operaciones a la vez no se traben entre sí)
// y devuelve su stock actual.
const bloquearProductos = async (cliente, productoIds) => {
  const { rows } = await cliente.query(
    'SELECT id, nombre, stock FROM productos WHERE id = ANY($1::int[]) ORDER BY id FOR UPDATE',
    [productoIds]
  );
  return new Map(rows.map((p) => [p.id, p]));
};

// ---------- Registrar un ingreso ----------

/**
 * POST /api/ingresos. Recibe mercancía de un pedido (enviado o recibido parcial): suma al stock solo lo
 * recibido, deja los movimientos de entrada y actualiza el estado del pedido.
 * `lineas`: [{ productoId, cantidadRecibida }]; las de 0 quedan en el documento como constancia.
 */
export const registrarIngreso = async ({ pedidoId, remision, observaciones, lineas }, { usuarioId }) =>
  enTransaccion(async (cliente) => {
    // FOR UPDATE: dos personas recibiendo el mismo pedido a la vez se atienden una después de la otra.
    const pedidoFila = await cliente.query(
      'SELECT numero, estado, proveedor_id FROM pedidos WHERE id = $1 FOR UPDATE',
      [pedidoId]
    );
    if (pedidoFila.rows.length === 0) throw new ErrorApi(404, 'NO_ENCONTRADO', 'El pedido no existe');
    const pedido = pedidoFila.rows[0];
    if (pedido.estado !== 'enviado' && pedido.estado !== 'recibido_parcial') {
      throw transicionInvalida('Solo se puede recibir mercancía de un pedido enviado o recibido parcial');
    }

    // Cada línea debe ser de un producto del pedido y no pasar de lo pendiente.
    const pendientes = await leerPendientes(cliente, pedidoId);
    const errores = [];
    lineas.forEach((linea, i) => {
      const producto = pendientes.get(linea.productoId);
      if (!producto) {
        errores.push({ campo: `lineas[${i}].productoId`, mensaje: 'Este producto no pertenece al pedido' });
      } else if (linea.cantidadRecibida > producto.pendiente) {
        errores.push({
          campo: `lineas[${i}].cantidadRecibida`,
          mensaje: `Solo quedan ${producto.pendiente} por recibir de "${producto.nombre}"`,
        });
      }
    });
    if (errores.length > 0) throw errorValidacion(errores);

    const creado = await cliente.query(
      `INSERT INTO ingresos (pedido_id, proveedor_id, usuario_id, remision, observaciones)
       VALUES ($1, $2, $3, $4, $5) RETURNING id, numero`,
      [pedidoId, pedido.proveedor_id, usuarioId, remision, observaciones]
    );
    const { id, numero } = creado.rows[0];

    for (const linea of lineas) {
      const producto = pendientes.get(linea.productoId);
      await cliente.query(
        `INSERT INTO ingresos_detalle (ingreso_id, producto_id, nombre, cantidad_pedida, pendiente_antes, cantidad_recibida)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [id, linea.productoId, producto.nombre, producto.cantidad, producto.pendiente, linea.cantidadRecibida]
      );
    }

    // Stock y movimientos: solo de lo que realmente llegó.
    const recibidas = lineas.filter((l) => l.cantidadRecibida > 0);
    await bloquearProductos(cliente, recibidas.map((l) => l.productoId));
    for (const linea of recibidas) {
      await cliente.query(
        'UPDATE productos SET stock = stock + $1, actualizado_en = now() WHERE id = $2',
        [linea.cantidadRecibida, linea.productoId]
      );
      // ENTRADA con la cantidad en positivo: el tipo dice la dirección. La referencia es el número del ingreso.
      await cliente.query(
        `INSERT INTO movimientos_inventario (producto_id, usuario_id, tipo_movimiento, cantidad, motivo, referencia)
         VALUES ($1, $2, 'ENTRADA', $3, $4, $5)`,
        [linea.productoId, usuarioId, linea.cantidadRecibida, `Ingreso ${numero} del pedido ${pedido.numero}`, numero]
      );
    }

    await recalcularEstadoPedido(cliente, pedidoId);
    await registrarActividad(
      { usuarioId, tipo: 'ingreso_registrado', descripcion: `Registró el ingreso ${numero} del pedido ${pedido.numero}.` },
      cliente
    );
    return obtenerIngreso(id, cliente);
  });

// ---------- Anular un ingreso ----------

/**
 * POST /api/ingresos/:id/anular. Baja del stock lo que había subido, deja los movimientos de salida,
 * marca el ingreso como anulado y recalcula el estado del pedido. Si alguna unidad ya se vendió y el
 * stock quedaría negativo, responde 409 STOCK_INSUFICIENTE y no cambia nada.
 */
export const anularIngreso = async (id, { motivo }, { usuarioId }) =>
  enTransaccion(async (cliente) => {
    // Primero el pedido y luego el ingreso, siempre en ese orden: así no se traban con "registrar".
    const previo = await cliente.query('SELECT pedido_id FROM ingresos WHERE id = $1', [id]);
    if (previo.rows.length === 0) throw ingresoNoEncontrado();
    const pedidoId = previo.rows[0].pedido_id;
    const pedido = (await cliente.query('SELECT numero FROM pedidos WHERE id = $1 FOR UPDATE', [pedidoId])).rows[0];

    const ingreso = (await cliente.query('SELECT numero, estado FROM ingresos WHERE id = $1 FOR UPDATE', [id])).rows[0];
    if (ingreso.estado === 'anulado') throw transicionInvalida('El ingreso ya está anulado');

    const lineas = (await leerLineas(cliente, id)).filter((l) => l.cantidadRecibida > 0);
    const productos = await bloquearProductos(cliente, lineas.map((l) => l.productoId));

    const faltantes = lineas
      .filter((l) => productos.get(l.productoId).stock < l.cantidadRecibida)
      .map((l) => {
        const disponible = productos.get(l.productoId).stock;
        return {
          campo: `lineas.${l.productoId}`,
          productoId: l.productoId,
          nombre: l.nombre,
          disponible,
          solicitado: l.cantidadRecibida,
          mensaje: disponible === 0 ? 'No hay unidades' : `Solo hay ${disponible} ${disponible === 1 ? 'unidad' : 'unidades'}`,
        };
      });
    if (faltantes.length > 0) {
      throw new ErrorApi(
        409,
        'STOCK_INSUFICIENTE',
        faltantes.length === 1 ? 'No hay stock suficiente para un producto' : 'No hay stock suficiente para algunos productos',
        faltantes
      );
    }

    for (const linea of lineas) {
      await cliente.query(
        'UPDATE productos SET stock = stock - $1, actualizado_en = now() WHERE id = $2',
        [linea.cantidadRecibida, linea.productoId]
      );
      await cliente.query(
        `INSERT INTO movimientos_inventario (producto_id, usuario_id, tipo_movimiento, cantidad, motivo, referencia)
         VALUES ($1, $2, 'SALIDA', $3, $4, $5)`,
        [linea.productoId, usuarioId, linea.cantidadRecibida, `Anulación del ingreso ${ingreso.numero}`, ingreso.numero]
      );
    }

    await cliente.query(
      `UPDATE ingresos SET estado = 'anulado', anulado_por = $1, anulado_en = now(), motivo_anulacion = $2 WHERE id = $3`,
      [usuarioId, motivo, id]
    );
    await recalcularEstadoPedido(cliente, pedidoId);
    await registrarActividad(
      { usuarioId, tipo: 'ingreso_anulado', descripcion: `Anuló el ingreso ${ingreso.numero} del pedido ${pedido.numero}.` },
      cliente
    );
    return obtenerIngreso(id, cliente);
  });