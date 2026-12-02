// T66: Inventario → Ingresos de mercancía. Pieza A: lista de documentos de ingreso.
import { api, ErrorApi } from './api.js';
import { cascaronHtml, activarCascaron } from './componentes/cascaron.js';
import { esc } from './componentes/formato.js';
import { tablaHtml, paginacionHtml, activarPaginacion } from './componentes/tabla.js';

const INGRESOS_POR_PAGINA = 20;

let raiz;
let estado;
const $ = (selector) => raiz.querySelector(selector);

const mensajeDe = (error) =>
  error instanceof ErrorApi ? error.message : 'Ocurrió un error inesperado.';

const esPantallaActual = () => location.hash.split('?')[0] === '#/inventario/ingresos';

// Fecha y hora en Colombia: dd/mm/aaaa, hh:mm
const fechaHora = (iso) =>
  new Intl.DateTimeFormat('es-CO', {
    timeZone: 'America/Bogota',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(iso));

const COLUMNAS = [
  { titulo: 'Número', celda: (ingreso) => `<strong>${esc(ingreso.numero)}</strong>` },
  { titulo: 'Fecha', celda: (ingreso) => esc(fechaHora(ingreso.creadoEn)) },
  { titulo: 'Pedido', celda: (ingreso) => esc(ingreso.pedido?.numero ?? '') },
  { titulo: 'Proveedor', celda: (ingreso) => esc(ingreso.proveedor?.nombre ?? '') },
  { titulo: 'Recibido por', celda: (ingreso) => esc(ingreso.recibidoPor?.nombre ?? '') },
  {
    titulo: 'Estado',
    celda: (ingreso) =>
      ingreso.estado === 'anulado'
        ? '<span class="insignia">Anulado</span>'
        : '<span class="insignia insignia-ok">Registrado</span>',
  },
  {
    titulo: 'Documento',
    celda: (ingreso) => `<a class="btn" href="#/inventario/ingresos/${ingreso.id}">Ver</a>`,
  },
];

const plantilla = (usuario) =>
  cascaronHtml({
    usuario,
    rutaActual: '/inventario/ingresos',
    contenido: `
      <div class="cabecera-pagina">
        <h1>Ingresos de mercancía</h1>
        <p>Documentos de ingreso de lo recibido de los proveedores</p>
      </div>

      <section class="tarjeta seccion" aria-labelledby="t-ingresos">
        <div class="seccion-cabecera">
          <h2 id="t-ingresos">Documentos de ingreso</h2>
          ${usuario.permisos?.includes('ingresos:crear') ? '<a class="btn btn-acento" href="#/inventario/ingresos/nuevo">Registrar ingreso</a>' : ''}
        </div>
        <div id="mensaje" role="alert"></div>
        <div id="listado"></div>
        <div id="paginacion"></div>
      </section>
    `,
  });

function pintarListado() {
  $('#mensaje').innerHTML = '';
  $('#listado').innerHTML = tablaHtml({
    titulo: 'Documentos de ingreso',
    columnas: COLUMNAS,
    filas: estado.ingresos,
    vacio: 'Todavía no hay ingresos de mercancía.',
  });
  $('#paginacion').innerHTML = paginacionHtml(estado.meta, 'ingresos');
}

async function cargarIngresos() {
  if (!esPantallaActual()) return;
  const vista = estado;
  const turno = ++vista.peticion;
  const parametros = new URLSearchParams({
    pagina: String(vista.pagina),
    limite: String(INGRESOS_POR_PAGINA),
  });

  try {
    const respuesta = await api(`/ingresos?${parametros}`);
    if (vista !== estado || !esPantallaActual() || turno !== vista.peticion) return;
    if (respuesta.data.length === 0 && respuesta.meta.total > 0 && vista.pagina > 1) {
      vista.pagina = Math.max(respuesta.meta.totalPaginas, 1);
      await cargarIngresos();
      return;
    }
    vista.ingresos = respuesta.data;
    vista.meta = respuesta.meta;
    pintarListado();
  } catch (error) {
    if (vista !== estado || !esPantallaActual() || turno !== vista.peticion) return;
    if (error.codigo !== 'NO_AUTENTICADO') {
      $('#listado').innerHTML = '';
      $('#mensaje').innerHTML = `<p class="mensaje mensaje-error">${esc(mensajeDe(error))}</p>`;
    }
  }
}

export function mostrarIngresos(contenedor, usuario) {
  raiz = contenedor;
  estado = {
    usuario,
    pagina: 1,
    peticion: 0,
    ingresos: [],
    meta: { total: 0, pagina: 1, limite: INGRESOS_POR_PAGINA, totalPaginas: 0 },
  };
  raiz.innerHTML = plantilla(usuario);
  activarCascaron(raiz);
  activarPaginacion($('#paginacion'), (numero) => {
    estado.pagina = numero;
    cargarIngresos();
  });
  $('#listado').innerHTML = '<p class="texto-suave">Cargando ingresos…</p>';
  cargarIngresos();
}