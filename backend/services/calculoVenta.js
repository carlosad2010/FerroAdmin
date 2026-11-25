// Cálculo de una venta (T48, CONTRATO_API.md §6.1).
// Funciones puras: no tocan la base de datos, así que se prueban con números a mano.
//
// Reglas:
// 1. Por línea: precio sin IVA × cantidad, redondeado al peso.
// 2. Cada línea lleva como máximo un descuento: el propio, o si no tiene, el de la venta.
// 3. Descuento, base e IVA de cada línea se redondean al peso. El IVA va sobre la base ya descontada.
// 4. Los totales de la venta son la suma de las líneas.

// Redondeo al peso (las mitades suben, como en caja).
const alPeso = (valor) => Math.round(valor);

// Porcentaje con hasta 2 decimales aplicado a un valor en pesos, sin errores de coma flotante:
// 10.5 % de 12.000 = 12.000 × 1050 / 10000.
const aplicarPorcentaje = (valor, porcentaje) =>
  alPeso((valor * Math.round(porcentaje * 100)) / 10000);

/**
 * Calcula una línea.
 * @param {object} linea { productoId, nombre, precioUnitario, tarifaIva, cantidad }
 * @param {object|null} descuento { id, nombre, porcentaje } o null. Un descuento libre trae id null.
 */
export const calcularLinea = (linea, descuento) => {
  const subtotal = alPeso(linea.precioUnitario * linea.cantidad);
  const descuentoPct = descuento ? descuento.porcentaje : 0;
  const descuentoValor = descuento ? aplicarPorcentaje(subtotal, descuentoPct) : 0;
  const base = subtotal - descuentoValor;
  const iva = aplicarPorcentaje(base, linea.tarifaIva);

  return {
    productoId: linea.productoId,
    nombre: linea.nombre,
    precioUnitario: linea.precioUnitario,
    tarifaIva: linea.tarifaIva,
    cantidad: linea.cantidad,
    descuentoId: descuento?.id ?? null,
    descuentoNombre: descuento?.nombre ?? null,
    descuentoPct,
    descuentoValor,
    base,
    iva,
    total: base + iva,
    subtotal, // no sale en el objeto Venta: sirve para sumar el subtotal de la venta
  };
};

/**
 * Calcula la venta completa.
 * @param {Array} lineas cada una con { ...datos de la línea, descuento } (descuento propio o null)
 * @param {object|null} descuentoVenta se aplica solo a las líneas sin descuento propio
 */
export const calcularVenta = (lineas, descuentoVenta = null) => {
  const calculadas = lineas.map((linea) => calcularLinea(linea, linea.descuento ?? descuentoVenta));

  const sumar = (campo) => calculadas.reduce((total, linea) => total + linea[campo], 0);

  // IVA agrupado por tarifa, de la más alta a la más baja (19, 5, 0), para la tirilla.
  const porTarifa = new Map();
  for (const linea of calculadas) {
    const grupo = porTarifa.get(linea.tarifaIva) ?? { tarifa: linea.tarifaIva, base: 0, iva: 0 };
    grupo.base += linea.base;
    grupo.iva += linea.iva;
    porTarifa.set(linea.tarifaIva, grupo);
  }

  return {
    lineas: calculadas.map(({ subtotal, ...linea }) => linea),
    subtotal: sumar('subtotal'),
    descuento: sumar('descuentoValor'),
    base: sumar('base'),
    iva: sumar('iva'),
    ivaPorTarifa: [...porTarifa.values()].sort((a, b) => b.tarifa - a.tarifa),
    total: sumar('total'),
  };
};
