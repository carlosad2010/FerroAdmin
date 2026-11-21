// Utilidades de formato compartidas por todas las pantallas (T35).
// Son funciones puras: reciben un valor y devuelven un texto, sin tocar la página.

// Los datos de la API se escriben con innerHTML: siempre deben pasar por aquí.
// Cambia los caracteres que el navegador tomaría como código (<, >, &, comillas).

export const esc = (valor) =>
  String(valor).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// Dibuja un icono del archivo iconos.svg. `extra` agrega clases, por ejemplo 'icono-sm'.
export const icono = (nombre, extra = '') =>
  `<svg class="icono ${extra}" aria-hidden="true" focusable="false"><use href="/iconos.svg#${nombre}" /></svg>`;

// --- Moneda (pesos colombianos) ---------------------------------------------
// Crear un Intl.NumberFormat cuesta; se crea una vez aquí y se reutiliza.
const pesosEnteros = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 });
const pesosConCentavos = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', minimumFractionDigits: 2 });

// Precio de un producto: sin decimales si es entero ("$ 28.500") y con dos si tiene
// centavos ("$ 28.500,50"). Es la misma regla que ya usaba inventario.js.
export const precio = (valor) => (Number.isInteger(valor) ? pesosEnteros : pesosConCentavos).format(valor);

// Ventas y totales: el contrato (§2) dice que van en pesos enteros.
export const pesos = (valor) => pesosEnteros.format(valor);

// --- Fechas -------------------------------------------------------------------
const relativo = new Intl.RelativeTimeFormat('es', { numeric: 'auto' });
// De la unidad más grande a la más pequeña, con su tamaño en segundos.
const UNIDADES = [
  ['year', 31536000],
  ['month', 2592000],
  ['day', 86400],
  ['hour', 3600],
  ['minute', 60],
];

// "hace 5 minutos", "ayer", "hace 2 días". `ahora` solo existe para poder probarla.
export function fechaRelativa(iso, ahora = Date.now()) {
  const segundos = Math.round((new Date(iso).getTime() - ahora) / 1000);
  if (Number.isNaN(segundos)) return '';
  for (const [unidad, tamano] of UNIDADES) {
    if (Math.abs(segundos) >= tamano) return relativo.format(Math.round(segundos / tamano), unidad);
  }
  return 'hace un momento';
}

// Fecha y hora en hora de Colombia, para historiales: "21 nov 2026, 3:30 p. m."
const formatoFecha = new Intl.DateTimeFormat('es-CO', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Bogota' });
export const fechaCorta = (iso) => formatoFecha.format(new Date(iso));
