import { esc } from './componentes/formato.js';

// Tirilla de 80 mm (T54, CONTRATO_API.md §5.11). Arma el comprobante con los datos de
// GET /api/ventas/:id y lo imprime desde el navegador. Es un documento interno, sin validez fiscal.
// En pantalla el contenedor está oculto; el CSS de impresión (app.css) deja solo la tirilla.

const pesos = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 });
const dinero = (valor) => esc(pesos.format(valor));
const fechaHora = (iso) =>
  new Date(iso).toLocaleString('es-CO', { timeZone: 'America/Bogota', dateStyle: 'short', timeStyle: 'short' });

const MEDIOS_DE_PAGO = { efectivo: 'Efectivo', tarjeta: 'Tarjeta', transferencia: 'Transferencia' };

// Una fila "texto ........ valor". Los dos lados ya vienen escapados.
const fila = (izquierda, derecha, clase = '') =>
  `<div class="tirilla-fila ${clase}"><span>${izquierda}</span><span>${derecha}</span></div>`;

const lineaHtml = (linea) => `
  <div class="tirilla-linea">
    <div>${esc(linea.nombre)}</div>
    ${fila(`${linea.cantidad} x ${dinero(linea.precioUnitario)}`, dinero(linea.precioUnitario * linea.cantidad))}
    ${
      linea.descuentoValor > 0
        ? fila(`Dto. ${esc(linea.descuentoNombre ?? '')} ${esc(linea.descuentoPct)}%`, `-${dinero(linea.descuentoValor)}`)
        : ''
    }
  </div>`;

export const tirillaHtml = (venta) => {
  const negocio = venta.negocio ?? {};
  const datosNegocio = [negocio.nit && `NIT ${negocio.nit}`, negocio.direccion, negocio.telefono && `Tel. ${negocio.telefono}`]
    .filter(Boolean)
    .map((texto) => `<div>${esc(texto)}</div>`)
    .join('');

  const anulada = venta.estado === 'anulada' && venta.anulacion;
  const bloqueAnulada = anulada
    ? `
      <div class="tirilla-anulada">
        <strong>*** ANULADA ***</strong>
        <div>${esc(fechaHora(venta.anulacion.en))}</div>
        <div>Motivo: ${esc(venta.anulacion.motivo)}</div>
      </div>`
    : '';

  const cliente = venta.cliente
    ? `${esc(venta.cliente.nombre)}<br>${esc(venta.cliente.tipoDocumento)} ${esc(venta.cliente.numeroDocumento)}`
    : 'Consumidor final';

  const ivaPorTarifa = (venta.ivaPorTarifa ?? [])
    .map((t) => fila(`IVA ${esc(t.tarifa)}% (base ${dinero(t.base)})`, dinero(t.iva)))
    .join('');

  const pago = [
    fila('Medio de pago', esc(MEDIOS_DE_PAGO[venta.medioPago] ?? venta.medioPago)),
    venta.recibido != null ? fila('Recibido', dinero(venta.recibido)) : '',
    venta.cambio != null ? fila('Cambio', dinero(venta.cambio)) : '',
    venta.referencia ? fila('Referencia', esc(venta.referencia)) : '',
  ].join('');

  return `
    <div class="tirilla">
      <div class="tirilla-centro">
        <strong>${esc(negocio.nombre || 'FerroAdmin')}</strong>
        ${datosNegocio}
      </div>
      ${bloqueAnulada}
      <hr />
      ${fila('Venta', `<strong>${esc(venta.numero)}</strong>`)}
      ${fila('Fecha', esc(fechaHora(venta.creadoEn)))}
      ${fila('Vendedor', esc(venta.vendedor?.nombre ?? ''))}
      <div>Cliente: ${cliente}</div>
      <hr />
      ${(venta.lineas ?? []).map(lineaHtml).join('')}
      <hr />
      ${fila('Subtotal', dinero(venta.subtotal))}
      ${fila('Descuentos', `${venta.descuento > 0 ? '-' : ''}${dinero(venta.descuento)}`)}
      ${fila('Base gravable', dinero(venta.base))}
      ${ivaPorTarifa}
      ${fila('TOTAL', dinero(venta.total), 'tirilla-total')}
      <hr />
      ${pago}
      <hr />
      <div class="tirilla-centro">
        ${negocio.mensaje ? `<div>${esc(negocio.mensaje)}</div>` : ''}
        <div>Documento sin validez fiscal</div>
      </div>
    </div>`;
};

/** Pone la tirilla en la página, abre el diálogo de impresión y la quita al terminar. */
export function imprimirTirilla(venta) {
  document.getElementById('tirilla-impresion')?.remove();
  const contenedor = document.createElement('div');
  contenedor.id = 'tirilla-impresion';
  contenedor.innerHTML = tirillaHtml(venta);
  document.body.appendChild(contenedor);
  document.body.classList.add('imprimiendo-tirilla');

  const limpiar = () => {
    document.body.classList.remove('imprimiendo-tirilla');
    contenedor.remove();
    window.removeEventListener('afterprint', limpiar);
  };
  window.addEventListener('afterprint', limpiar);
  window.print();
}