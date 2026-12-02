// T53: cálculo de la venta en el navegador. Es solo un ESTIMADO para mostrar el carrito:
// el servidor vuelve a calcular todo al cobrar (CONTRATO_API.md §6.1, backend/services/calculoVenta.js).
// Funciones puras, con las mismas reglas de redondeo del servidor.

const alPeso = (valor) => Math.round(valor);

// Porcentaje con hasta 2 decimales sin errores de coma flotante: 10.5 % de 12.000 = 12.000 × 1050 / 10000.
const aplicarPorcentaje = (valor, porcentaje) =>
  alPeso((valor * Math.round(porcentaje * 100)) / 10000);

/** Una línea: precio × cantidad, menos su descuento; el IVA va sobre la base ya descontada. */
export const calcularLinea = (linea, descuento) => {
  const subtotal = alPeso(linea.precio * linea.cantidad);
  const descuentoPct = descuento ? descuento.porcentaje : 0;
  const descuentoValor = descuento ? aplicarPorcentaje(subtotal, descuentoPct) : 0;
  const base = subtotal - descuentoValor;
  const iva = aplicarPorcentaje(base, linea.tarifaIva);
  return { ...linea, subtotal, descuentoPct, descuentoValor, base, iva, total: base + iva };
};

/** La venta: el descuento de la venta solo se aplica a las líneas que no tienen uno propio. */
export const calcularVenta = (lineas, descuentoVenta = null) => {
  const calculadas = lineas.map((linea) => calcularLinea(linea, linea.descuento ?? descuentoVenta));
  const sumar = (campo) => calculadas.reduce((total, linea) => total + linea[campo], 0);
  return {
    lineas: calculadas,
    subtotal: sumar('subtotal'),
    descuento: sumar('descuentoValor'),
    base: sumar('base'),
    iva: sumar('iva'),
    total: sumar('total'),
  };
};