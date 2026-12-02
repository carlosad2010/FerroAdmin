// T66: Inventario → Ingresos de mercancía. Pieza A: lista de documentos de ingreso.
// Pieza B: filtros por estado, proveedor y rango de fechas.
import { api, ErrorApi } from './api.js';
import { cascaronHtml, activarCascaron } from './componentes/cascaron.js';
import { esc } from './componentes/formato.js';
import { tablaHtml, paginacionHtml, activarPaginacion } from './componentes/tabla.js';

const INGRESOS_POR_PAGINA = 20;
const ESTADOS = [
  ['registrado', 'Registrado'],
  ['anulado', 'Anulado'],
];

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
  { titulo: 'Número', celda: (ingreso) => `<strong style="white-space: nowrap">${esc(ingreso.numero)}</strong>` },
  { titulo: 'Fecha', celda: (ingreso) => esc(fechaHora(ingreso.creadoEn)) },
  { titulo: 'Pedido', celda: (ingreso) => `<span style="white-space: nowrap">${esc(ingreso.pedido?.numero ?? '')}</span>` },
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

        <div class="herramientas">
          <div class="campo">
            <label for="filtro-estado">Estado</label>
            <select id="filtro-estado">
              <option value="">Todos los estados</option>
              ${ESTADOS.map(([valor, texto]) => `<option value="${valor}">${texto}</option>`).join('')}
            </select>
          </div>
          <div class="campo">
            <label for="filtro-proveedor">Proveedor</label>
            <select id="filtro-proveedor">
              <option value="">Todos los proveedores</option>
            </select>
          </div>
          <div class="campo">
            <label for="filtro-desde">Desde</label>
            <input id="filtro-desde" type="date" />
          </div>
          <div class="campo">
            <label for="filtro-hasta">Hasta</label>
            <input id="filtro-hasta" type="date" />
          </div>
        </div>

        <div id="mensaje" role="alert"></div>
        <div id="listado"></div>
        <div id="paginacion"></div>
      </section>
    `,
  });

const hayFiltros = () =>
  Boolean(estado.filtroEstado || estado.proveedorId || $('#filtro-desde').value || $('#filtro-hasta').value);

function pintarListado() {
  $('#mensaje').innerHTML = '';
  $('#listado').innerHTML = tablaHtml({
    titulo: 'Documentos de ingreso',
    columnas: COLUMNAS,
    filas: estado.ingresos,
    vacio: hayFiltros()
      ? 'No hay ingresos que coincidan con los filtros.'
      : 'Todavía no hay ingresos de mercancía.',
  });
  $('#paginacion').innerHTML = paginacionHtml(estado.meta, 'ingresos');
}

async function cargarIngresos() {
  if (!esPantallaActual()) return;
  const vista = estado;
  const turno = ++vista.peticion;
  const desde = $('#filtro-desde').value;
  const hasta = $('#filtro-hasta').value;
  if (desde && hasta && hasta < desde) {
    $('#mensaje').innerHTML =
      '<p class="mensaje mensaje-error">La fecha «Hasta» no puede ser anterior a «Desde».</p>';
    return;
  }

  const parametros = new URLSearchParams({
    pagina: String(vista.pagina),
    limite: String(INGRESOS_POR_PAGINA),
  });
  if (vista.filtroEstado) parametros.set('estado', vista.filtroEstado);
  if (vista.proveedorId) parametros.set('proveedorId', vista.proveedorId);
  if (desde) parametros.set('desde', desde);
  if (hasta) parametros.set('hasta', hasta);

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

// Llena el filtro con todos los proveedores (también los inactivos, por si tienen ingresos).
async function cargarProveedores() {
  const vista = estado;
  const proveedores = [];
  let pagina = 1;
  let totalPaginas = 1;
  do {
    const { data, meta } = await api(`/proveedores?pagina=${pagina}&limite=100`);
    proveedores.push(...data);
    totalPaginas = meta.totalPaginas;
    pagina += 1;
  } while (pagina <= totalPaginas);
  if (vista !== estado || !esPantallaActual()) return;
  const filtro = $('#filtro-proveedor');
  const seleccionado = filtro.value;
  const opciones = proveedores
    .map((proveedor) => `<option value="${proveedor.id}">${esc(proveedor.nombre)}</option>`)
    .join('');
  filtro.innerHTML = `<option value="">Todos los proveedores</option>${opciones}`;
  filtro.value = seleccionado;
}

function activarFiltros() {
  for (const [selector, propiedad] of [
    ['#filtro-estado', 'filtroEstado'],
    ['#filtro-proveedor', 'proveedorId'],
    ['#filtro-desde', 'desde'],
    ['#filtro-hasta', 'hasta'],
  ]) {
    $(selector).addEventListener('change', (evento) => {
      estado[propiedad] = evento.target.value;
      estado.pagina = 1;
      cargarIngresos();
    });
  }
}

export function mostrarIngresos(contenedor, usuario) {
  raiz = contenedor;
  estado = {
    usuario,
    filtroEstado: '',
    proveedorId: '',
    desde: '',
    hasta: '',
    pagina: 1,
    peticion: 0,
    ingresos: [],
    meta: { total: 0, pagina: 1, limite: INGRESOS_POR_PAGINA, totalPaginas: 0 },
  };
  raiz.innerHTML = plantilla(usuario);
  activarCascaron(raiz);
  activarFiltros();
  activarPaginacion($('#paginacion'), (numero) => {
    estado.pagina = numero;
    cargarIngresos();
  });
  $('#listado').innerHTML = '<p class="texto-suave">Cargando ingresos…</p>';
  cargarIngresos();
  const vista = estado;
  cargarProveedores().catch((error) => {
    if (vista === estado && esPantallaActual() && error.codigo !== 'NO_AUTENTICADO') {
      $('#mensaje').innerHTML = `<p class="mensaje mensaje-error">${esc(mensajeDe(error))}</p>`;
    }
  });
}