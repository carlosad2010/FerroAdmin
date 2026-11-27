import { pool } from '../config/db.js';
import { registrarActividad } from './actividad.js';
import { calcularVenta } from './calculoVenta.js';
import { leerDescuentosParaVenta, obtenerTope } from './descuentos.js';
import { ErrorApi } from './productos.js';

// Ventas del POS (T48, CONTRATO_API.md §5.11 y §6.1).
// No conoce req ni res: recibe datos ya validados y devuelve objetos del contrato.

const errorCampo = (campo, mensaje) =>
  new ErrorApi(400, 'VALIDACION', 'Hay campos con errores', [{ campo, mensaje }]);

const ventaNoEncontrada = () => new ErrorApi(404, 'NO_ENCONTRADO', 'La venta no existe');

const formatoPesos = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 });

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

// Datos del negocio para la tirilla (§11.1). Los entrega el cliente; mientras no
// estén en el .env, salen vacíos.
const datosNegocio = () => ({
  nombre: process.env.NEGOCIO_NOMBRE ?? '',
  nit: process.env.NEGOCIO_NIT ?? '',
  direccion: process.env.NEGOCIO_DIRECCION ?? '',
  telefono: process.env.NEGOCIO_TELEFONO ?? '',
  mensaje: process.env.NEGOCIO_MENSAJE ?? '',
});

// ---------- Lectura ----------

const COLUMNAS_VENTA = `
  v.id, v.numero, v.estado, v.subtotal, v.descuento, v.base, v.iva, v.total,
  v.medio_pago, v.recibido, v.cambio, v.referencia, v.creado_en,
  v.anulada_en, v.motivo_anulacion,
  ve.id AS vendedor_id, ve.nombre AS vendedor_nombre,
  cl.id AS cliente_id, cl.tipo_documento AS cliente_tipo_documento,
  cl.numero_documento AS cliente_numero_documento,
  COALESCE(cl.razon_social, concat_ws(' ', cl.nombres, cl.apellidos)) AS cliente_nombre,
  an.id AS anulada_por_id, an.nombre AS anulada_por_nombre
`;

const JOINS_VENTA = `
  JOIN usuarios ve ON ve.id = v.usuario_id
  LEFT JOIN clientes cl ON cl.id = v.cliente_id
  LEFT JOIN usuarios an ON an.id = v.anulada_por
`;

// Los montos son BIGINT: pg los entrega como texto y se pasan a Number (pesos enteros).
const pesos = (valor) => (valor === null ? null : Number(valor));

const aVenta = (fila) => ({
  id: fila.id,
  numero: fila.numero,
  estado: fila.estado,
  vendedor: { id: fila.vendedor_id, nombre: fila.vendedor_nombre },
  cliente:
    fila.cliente_id === null
      ? null
      : {
          id: fila.cliente_id,
          nombre: fila.cliente_nombre,
          tipoDocumento: fila.cliente_tipo_documento,
          numeroDocumento: fila.cliente_numero_documento,
        },
  subtotal: pesos(fila.subtotal),
  descuento: pesos(fila.descuento),
  base: pesos(fila.base),
  iva: pesos(fila.iva),
  total: pesos(fila.total),
  medioPago: fila.medio_pago,
  recibido: pesos(fila.recibido),
  cambio: pesos(fila.cambio),
  referencia: fila.referencia,
  creadoEn: fila.creado_en,
  anulacion:
    fila.estado === 'anulada'
      ? {
          por: fila.anulada_por_id === null ? null : { id: fila.anulada_por_id, nombre: fila.anulada_por_nombre },
          en: fila.anulada_en,
          motivo: fila.motivo_anulacion,
        }
      : null,
});

const aLinea = (fila) => ({
  productoId: fila.producto_id,
  nombre: fila.nombre,
  precioUnitario: Number(fila.precio_unitario),
  tarifaIva: fila.tarifa_iva,
  cantidad: fila.cantidad,
  descuentoId: fila.descuento_id,
  descuentoNombre: fila.descuento_nombre,
  descuentoPct: Number(fila.descuento_pct),
  descuentoValor: pesos(fila.descuento_valor),
  base: pesos(fila.base),
  iva: pesos(fila.iva),
  total: pesos(fila.total),
});

/**
 * Venta completa (con lineas, ivaPorTarifa y negocio), en el orden del §5.1.
 * Si `soloDelVendedor` trae un id, una venta de otro vendedor responde 404.
 */
const leerVentaCompleta = async (cliente, id, { soloDelVendedor = null } = {}) => {
  const valores = [id];
  let condicion = 'v.id = $1';
  if (soloDelVendedor !== null) {
    valores.push(soloDelVendedor);
    condicion += ' AND v.usuario_id = $2';
  }

  const encabezado = await cliente.query(
    `SELECT ${COLUMNAS_VENTA} FROM ventas v ${JOINS_VENTA} WHERE ${condicion}`,
    valores
  );
  if (encabezado.rows.length === 0) throw ventaNoEncontrada();

  const detalle = await cliente.query(
    `SELECT producto_id, nombre, precio_unitario, tarifa_iva, cantidad, descuento_id,
            descuento_nombre, descuento_pct, descuento_valor, base, iva, total
     FROM ventas_detalle WHERE venta_id = $1 ORDER BY id`,
    [id]
  );

  const lineas = detalle.rows.map(aLinea);
  const porTarifa = new Map();
  for (const linea of lineas) {
    const grupo = porTarifa.get(linea.tarifaIva) ?? { tarifa: linea.tarifaIva, base: 0, iva: 0 };
    grupo.base += linea.base;
    grupo.iva += linea.iva;
    porTarifa.set(linea.tarifaIva, grupo);
  }

  const { medioPago, recibido, cambio, referencia, creadoEn, anulacion, ...resto } = aVenta(encabezado.rows[0]);
  const { subtotal, descuento, base, iva, total, ...cabecera } = resto;
  return {
    ...cabecera,
    lineas,
    subtotal,
    descuento,
    base,
    iva,
    ivaPorTarifa: [...porTarifa.values()].sort((a, b) => b.tarifa - a.tarifa),
    total,
    medioPago,
    recibido,
    cambio,
    referencia,
    creadoEn,
    anulacion,
    negocio: datosNegocio(),
  };
};

export const obtenerVenta = async (id, { soloDelVendedor = null } = {}) =>
  leerVentaCompleta(pool, id, { soloDelVendedor });

/** GET /api/ventas: historial, del más reciente al más antiguo, sin lineas. */
export const listarVentas = async ({ desde, hasta, estado, clienteId, buscar, vendedorId, pagina, limite }) => {
  const condiciones = [];
  const valores = [];

  // desde y hasta son días en hora de Colombia (§8.4); hasta incluye todo ese día.
  if (desde) {
    valores.push(desde);
    condiciones.push(`v.creado_en >= ($${valores.length}::date AT TIME ZONE 'America/Bogota')`);
  }
  if (hasta) {
    valores.push(hasta);
    condiciones.push(`v.creado_en < (($${valores.length}::date + 1) AT TIME ZONE 'America/Bogota')`);
  }
  if (estado) {
    valores.push(estado);
    condiciones.push(`v.estado = $${valores.length}`);
  }
  if (clienteId !== undefined) {
    valores.push(clienteId);
    condiciones.push(`v.cliente_id = $${valores.length}`);
  }
  if (buscar) {
    valores.push(`%${buscar.replace(/[\\%_]/g, '\\$&')}%`);
    condiciones.push(`v.numero ILIKE $${valores.length} ESCAPE '\\'`);
  }
  if (vendedorId !== undefined) {
    valores.push(vendedorId);
    condiciones.push(`v.usuario_id = $${valores.length}`);
  }

  const where = condiciones.length ? `WHERE ${condiciones.join(' AND ')}` : '';
  const conteo = await pool.query(`SELECT COUNT(*)::int AS total FROM ventas v ${where}`, valores);
  const total = conteo.rows[0].total;

  const resultado = await pool.query(
    `SELECT ${COLUMNAS_VENTA}
     FROM ventas v
     ${JOINS_VENTA}
     ${where}
     ORDER BY v.creado_en DESC, v.id DESC
     LIMIT $${valores.length + 1} OFFSET $${valores.length + 2}`,
    [...valores, limite, (pagina - 1) * limite]
  );

  return {
    data: resultado.rows.map(aVenta),
    meta: { total, pagina, limite, totalPaginas: Math.ceil(total / limite) },
  };
};

// ---------- Registro ----------

// Comprueba que un descuento creado se pueda usar en esta venta (§6.1, regla 2).
const comprobarDescuento = (descuento, campo, tope, producto = null) => {
  if (!descuento) throw errorCampo(campo, 'El descuento no existe');
  if (!descuento.activo) throw errorCampo(campo, `El descuento "${descuento.nombre}" está inactivo`);
  if (!descuento.vigente) throw errorCampo(campo, `El descuento "${descuento.nombre}" no está vigente`);
  if (descuento.porcentaje > tope) {
    throw errorCampo(campo, `El descuento "${descuento.nombre}" supera el tope de descuento (${tope} %)`);
  }
  if (producto === null) {
    // Descuento de toda la venta: tiene que ser de alcance "venta".
    if (descuento.alcance !== 'venta') {
      throw errorCampo(campo, `El descuento "${descuento.nombre}" no es para toda la venta`);
    }
    return;
  }
  const aplica =
    descuento.alcance === 'venta' ||
    (descuento.alcance === 'producto' && descuento.productoId === producto.id) ||
    (descuento.alcance === 'categoria' && descuento.categoriaId === producto.categoriaId);
  if (!aplica) {
    throw errorCampo(campo, `El descuento "${descuento.nombre}" no aplica a ${producto.nombre}`);
  }
};

// Descuento escrito a mano por el administrador: solo hasta el tope.
const descuentoLibre = (porcentaje, campo, tope) => {
  if (porcentaje > tope) throw errorCampo(campo, `No puede superar el tope de descuento (${tope} %)`);
  return { id: null, nombre: 'Descuento libre', porcentaje };
};

/**
 * POST /api/ventas. Todo en una transacción: si algo falla, no se guarda nada.
 * Los precios, el IVA y los totales los calcula el servidor (§5.11).
 */
export const registrarVenta = async (
  { items, descuentoVentaId, descuentoVentaLibrePct, clienteId, medioPago, recibido, referencia },
  { usuarioId }
) =>
  enTransaccion(async (cliente) => {
    const tope = await obtenerTope(cliente);

    // 1. Bloquea los productos (en orden de id, para que dos ventas no se esperen en círculo).
    const ids = items.map((item) => item.productoId);
    const filas = await cliente.query(
      `SELECT id, nombre, precio, tarifa_iva, stock, activo, categoria_id
       FROM productos WHERE id = ANY($1::int[]) ORDER BY id FOR UPDATE`,
      [ids]
    );
    const productos = new Map(
      filas.rows.map((fila) => [
        fila.id,
        {
          id: fila.id,
          nombre: fila.nombre,
          precio: Number(fila.precio),
          tarifaIva: fila.tarifa_iva,
          stock: fila.stock,
          activo: fila.activo,
          categoriaId: fila.categoria_id,
        },
      ])
    );

    items.forEach((item, i) => {
      const producto = productos.get(item.productoId);
      if (!producto) throw new ErrorApi(404, 'NO_ENCONTRADO', `El producto ${item.productoId} no existe`);
      if (!producto.activo) throw errorCampo(`items[${i}].productoId`, `${producto.nombre} está inactivo`);
    });

    // 2. Cliente (opcional: sin él es "Consumidor final").
    if (clienteId !== undefined && clienteId !== null) {
      const fila = await cliente.query('SELECT activo FROM clientes WHERE id = $1', [clienteId]);
      if (fila.rows.length === 0) throw new ErrorApi(404, 'NO_ENCONTRADO', 'El cliente no existe');
      if (!fila.rows[0].activo) throw errorCampo('clienteId', 'El cliente está inactivo');
    }

    // 3. Descuentos: cada línea, como máximo uno (§6.1).
    const idsDescuentos = [
      ...items.map((item) => item.descuentoId).filter((id) => id !== undefined),
      ...(descuentoVentaId !== undefined ? [descuentoVentaId] : []),
    ];
    const descuentos = await leerDescuentosParaVenta(cliente, [...new Set(idsDescuentos)]);

    let descuentoVenta = null;
    if (descuentoVentaId !== undefined) {
      descuentoVenta = descuentos.get(descuentoVentaId);
      comprobarDescuento(descuentoVenta, 'descuentoVentaId', tope);
    } else if (descuentoVentaLibrePct !== undefined) {
      descuentoVenta = descuentoLibre(descuentoVentaLibrePct, 'descuentoVentaLibrePct', tope);
    }

    const lineas = items.map((item, i) => {
      const producto = productos.get(item.productoId);
      let descuento = null;
      if (item.descuentoId !== undefined) {
        descuento = descuentos.get(item.descuentoId);
        comprobarDescuento(descuento, `items[${i}].descuentoId`, tope, producto);
      } else if (item.descuentoLibrePct !== undefined) {
        descuento = descuentoLibre(item.descuentoLibrePct, `items[${i}].descuentoLibrePct`, tope);
      }
      return {
        productoId: producto.id,
        nombre: producto.nombre,
        precioUnitario: producto.precio,
        tarifaIva: producto.tarifaIva,
        cantidad: item.cantidad,
        descuento,
      };
    });

    // 4. Stock: si algún producto no alcanza, no se guarda nada y se informa cada uno (§3.2).
    const faltantes = items
      .map((item) => ({ item, producto: productos.get(item.productoId) }))
      .filter(({ item, producto }) => producto.stock < item.cantidad)
      .map(({ item, producto }) => ({
        campo: `items.${producto.id}`,
        productoId: producto.id,
        nombre: producto.nombre,
        disponible: producto.stock,
        solicitado: item.cantidad,
        mensaje: producto.stock === 0 ? 'No hay unidades' : `Solo hay ${producto.stock} ${producto.stock === 1 ? 'unidad' : 'unidades'}`,
      }));
    if (faltantes.length > 0) {
      throw new ErrorApi(
        409,
        'STOCK_INSUFICIENTE',
        faltantes.length === 1 ? 'No hay stock suficiente para un producto' : 'No hay stock suficiente para algunos productos',
        faltantes
      );
    }

    // 5. Cálculo y pago.
    const calculo = calcularVenta(lineas, descuentoVenta);
    let cambio = null;
    if (medioPago === 'efectivo') {
      if (recibido < calculo.total) {
        throw errorCampo('recibido', `Lo recibido no alcanza: el total es ${formatoPesos.format(calculo.total)}`);
      }
      cambio = recibido - calculo.total;
    }

    // 6. Guarda la venta, sus líneas, el stock, los movimientos y la actividad.
    const venta = await cliente.query(
      `INSERT INTO ventas (usuario_id, cliente_id, subtotal, descuento, base, iva, total,
                           medio_pago, recibido, cambio, referencia)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       RETURNING id, numero`,
      [
        usuarioId,
        clienteId ?? null,
        calculo.subtotal,
        calculo.descuento,
        calculo.base,
        calculo.iva,
        calculo.total,
        medioPago,
        medioPago === 'efectivo' ? recibido : null,
        cambio,
        medioPago === 'efectivo' ? null : referencia ?? null,
      ]
    );
    const { id: ventaId, numero } = venta.rows[0];

    for (const linea of calculo.lineas) {
      await cliente.query(
        `INSERT INTO ventas_detalle (venta_id, producto_id, nombre, precio_unitario, tarifa_iva, cantidad,
                                     descuento_id, descuento_nombre, descuento_pct, descuento_valor,
                                     base, iva, total)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
        [
          ventaId,
          linea.productoId,
          linea.nombre,
          linea.precioUnitario,
          linea.tarifaIva,
          linea.cantidad,
          linea.descuentoId,
          linea.descuentoNombre,
          linea.descuentoPct,
          linea.descuentoValor,
          linea.base,
          linea.iva,
          linea.total,
        ]
      );
      await cliente.query(
        'UPDATE productos SET stock = stock - $1, actualizado_en = now() WHERE id = $2',
        [linea.cantidad, linea.productoId]
      );
      // SALIDA con la cantidad en positivo: el tipo dice la dirección. La referencia es el número de venta.
      await cliente.query(
        `INSERT INTO movimientos_inventario (producto_id, usuario_id, tipo_movimiento, cantidad, motivo, referencia)
         VALUES ($1, $2, 'SALIDA', $3, $4, $5)`,
        [linea.productoId, usuarioId, linea.cantidad, `Venta ${numero}`, numero]
      );
    }

    await registrarActividad(
      {
        usuarioId,
        tipo: 'venta_registrada',
        descripcion: `Registró la venta ${numero} por ${formatoPesos.format(calculo.total)}.`,
      },
      cliente
    );

    return leerVentaCompleta(cliente, ventaId);
  });

// ---------- Anular una venta (T49) ----------

/**
 * POST /api/ventas/:id/anular. Anula la venta COMPLETA, en cualquier fecha: devuelve al stock lo
 * vendido en cada línea, deja los movimientos de entrada y marca la venta como anulada (quién,
 * cuándo y por qué). La venta no se borra: sigue en el historial con la marca ANULADA.
 * Un producto inactivo también recibe su stock de vuelta.
 */
export const anularVenta = async (id, { motivo }, { usuarioId }) =>
  enTransaccion(async (cliente) => {
    // FOR UPDATE: dos administradores anulando la misma venta a la vez se atienden uno después del otro.
    const venta = await cliente.query('SELECT numero, estado, total FROM ventas WHERE id = $1 FOR UPDATE', [id]);
    if (venta.rows.length === 0) throw ventaNoEncontrada();
    const { numero, estado, total } = venta.rows[0];
    if (estado === 'anulada') throw new ErrorApi(409, 'TRANSICION_INVALIDA', 'La venta ya está anulada');

    // Lo vendido, sumado por producto.
    const lineas = await cliente.query(
      `SELECT producto_id, SUM(cantidad)::int AS cantidad
       FROM ventas_detalle WHERE venta_id = $1 GROUP BY producto_id ORDER BY producto_id`,
      [id]
    );

    // Se bloquean los productos en orden de id, igual que al vender, para que dos operaciones a la vez no se esperen en círculo.
    await cliente.query(
      'SELECT id FROM productos WHERE id = ANY($1::int[]) ORDER BY id FOR UPDATE',
      [lineas.rows.map((linea) => linea.producto_id)]
    );

    for (const linea of lineas.rows) {
      await cliente.query(
        'UPDATE productos SET stock = stock + $1, actualizado_en = now() WHERE id = $2',
        [linea.cantidad, linea.producto_id]
      );
      // ENTRADA con la cantidad en positivo: el tipo dice la dirección. La referencia es el número de la venta.
      await cliente.query(
        `INSERT INTO movimientos_inventario (producto_id, usuario_id, tipo_movimiento, cantidad, motivo, referencia)
         VALUES ($1, $2, 'ENTRADA', $3, $4, $5)`,
        [linea.producto_id, usuarioId, linea.cantidad, `Anulación de la venta ${numero}`, numero]
      );
    }

    await cliente.query(
      `UPDATE ventas SET estado = 'anulada', anulada_por = $1, anulada_en = now(), motivo_anulacion = $2
       WHERE id = $3`,
      [usuarioId, motivo, id]
    );
    await registrarActividad(
      {
        usuarioId,
        tipo: 'venta_anulada',
        descripcion: `Anuló la venta ${numero} por ${formatoPesos.format(Number(total))}.`,
      },
      cliente
    );

    return leerVentaCompleta(cliente, id);
  });
