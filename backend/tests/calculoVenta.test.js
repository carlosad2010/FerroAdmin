// Pruebas del cálculo de la venta (T48, CONTRATO_API.md §6.1).
// Son funciones puras: no necesitan base de datos.
//
// Cómo ejecutarlas, desde backend/:   npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calcularLinea, calcularVenta } from '../services/calculoVenta.js';

const martillo = { productoId: 15, nombre: 'Martillo de uña 16 oz', precioUnitario: 28500, tarifaIva: 19, cantidad: 2 };
const tornillos = { productoId: 22, nombre: 'Tornillos (bolsa)', precioUnitario: 4000, tarifaIva: 0, cantidad: 3 };
const cinta = { productoId: 31, nombre: 'Cinta métrica 5 m', precioUnitario: 9000, tarifaIva: 5, cantidad: 1 };
const promoMartillos = { id: 2, nombre: 'Promo martillos', porcentaje: 10 };
const clienteFrecuente = { id: 3, nombre: 'Cliente frecuente', porcentaje: 10 };

test('el ejemplo numérico del contrato §6.1 da exactamente sus valores', () => {
  const venta = calcularVenta(
    [{ ...martillo, descuento: promoMartillos }, { ...tornillos }, { ...cinta }],
    clienteFrecuente
  );

  assert.deepEqual(
    venta.lineas.map(({ descuentoValor, base, iva, total, descuentoNombre }) => ({ descuentoValor, base, iva, total, descuentoNombre })),
    [
      { descuentoValor: 5700, base: 51300, iva: 9747, total: 61047, descuentoNombre: 'Promo martillos' },
      { descuentoValor: 1200, base: 10800, iva: 0, total: 10800, descuentoNombre: 'Cliente frecuente' },
      { descuentoValor: 900, base: 8100, iva: 405, total: 8505, descuentoNombre: 'Cliente frecuente' },
    ]
  );
  assert.equal(venta.subtotal, 78000);
  assert.equal(venta.descuento, 7800);
  assert.equal(venta.base, 70200);
  assert.equal(venta.iva, 10152);
  assert.equal(venta.total, 80352);
  assert.deepEqual(venta.ivaPorTarifa, [
    { tarifa: 19, base: 51300, iva: 9747 },
    { tarifa: 5, base: 8100, iva: 405 },
    { tarifa: 0, base: 10800, iva: 0 },
  ]);
});

test('el descuento de la venta no se acumula con el propio de la línea', () => {
  const venta = calcularVenta([{ ...martillo, descuento: promoMartillos }], { id: 9, nombre: 'Otro', porcentaje: 5 });
  assert.equal(venta.lineas[0].descuentoId, 2);
  assert.equal(venta.lineas[0].descuentoPct, 10);
});

test('sin descuentos: base = subtotal y descuento 0', () => {
  const linea = calcularLinea(cinta, null);
  assert.deepEqual(
    { descuentoId: linea.descuentoId, descuentoPct: linea.descuentoPct, descuentoValor: linea.descuentoValor, base: linea.base, iva: linea.iva, total: linea.total },
    { descuentoId: null, descuentoPct: 0, descuentoValor: 0, base: 9000, iva: 450, total: 9450 }
  );
});

test('precios con centavos y porcentajes con decimales se redondean al peso', () => {
  // 3 × 1.234,55 = 3.703,65 → 3.704; 12,5 % = 463; base 3.241; IVA 19 % = 615,79 → 616
  const linea = calcularLinea(
    { productoId: 1, nombre: 'X', precioUnitario: 1234.55, tarifaIva: 19, cantidad: 3 },
    { id: null, nombre: 'Descuento libre', porcentaje: 12.5 }
  );
  assert.equal(linea.descuentoValor, 463);
  assert.equal(linea.base, 3241);
  assert.equal(linea.iva, 616);
  assert.equal(linea.total, 3857);
  assert.equal(linea.descuentoId, null);
  assert.equal(linea.descuentoNombre, 'Descuento libre');
});

test('las mitades de peso suben (redondeo de caja)', () => {
  // 5 % de 10 = 0,5 → 1
  const linea = calcularLinea({ productoId: 1, nombre: 'X', precioUnitario: 10, tarifaIva: 5, cantidad: 1 }, null);
  assert.equal(linea.iva, 1);
});

test('el objeto línea tiene los campos del contrato y no expone el subtotal interno', () => {
  const venta = calcularVenta([martillo]);
  assert.deepEqual(Object.keys(venta.lineas[0]), [
    'productoId', 'nombre', 'precioUnitario', 'tarifaIva', 'cantidad', 'descuentoId',
    'descuentoNombre', 'descuentoPct', 'descuentoValor', 'base', 'iva', 'total',
  ]);
});
