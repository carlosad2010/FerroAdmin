import { api, ErrorApi } from './api.js';
import { cascaronHtml, activarCascaron } from './componentes/cascaron.js';
import { esc } from './componentes/formato.js';
import { tablaHtml, paginacionHtml, activarPaginacion } from './componentes/tabla.js';
import { imprimirTirilla } from './tirilla.js';
import { abrirModal, campo, marcar } from './componentes/modal.js';

// Historial de ventas (T54, CONTRATO_API.md §5.11). Copia el molde de clientes.js:
// listado con filtros y paginación. La tirilla de 80 mm y la marca ANULADA completa se
// agregan en las piezas siguientes de la T54.
// El servidor decide qué ventas ve cada quien: el empleado solo las suyas, el administrador todas.

const VENTAS_POR_PAGINA = 20;
const ESPERA_BUSQUEDA_MS = 300;

let raiz;
let estado;
const $ = (selector) => raiz.querySelector(selector);

const mensajeDe = (error) =>
  error instanceof ErrorApi ? error.message : 'Ocurrió un error inesperado.';

const esPantallaActual = () => location.hash.split('?')[0] === '#/ventas/historial';

// Dinero en pesos enteros (COP) y fechas en hora de Colombia, como pide el contrato (§2).
const pesos = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 });
const fechaHora = (iso) =>
  new Date(iso).toLocaleString('es-CO', { timeZone: 'America/Bogota', dateStyle: 'short', timeStyle: 'short' });

const MEDIOS_DE_PAGO = { efectivo: 'Efectivo', tarjeta: 'Tarjeta', transferencia: 'Transferencia' };

const plantilla = (usuario) =>
  cascaronHtml({
    usuario,
    rutaActual: '/ventas/historial',
    buscador: {
      etiqueta: 'Buscar venta por número',
      placeholder: 'Buscar por número (V-000001)',
      maxlength: 20,
    },
    contenido: `
      <div class="cabecera-pagina">
        <h1>Historial de ventas</h1>
        <p>${estado.verTodas ? 'Todas las ventas del negocio' : 'Tus ventas registradas'}</p>
      </div>

      <section class="tarjeta seccion" aria-labelledby="t-ventas">
        <div class="seccion-cabecera">
          <h2 id="t-ventas">Ventas</h2>
        </div>

        <div class="herramientas herramientas-ventas">
          <div class="campo">
            <label for="filtro-estado">Estado</label>
            <select id="filtro-estado">
              <option value="">Todas</option>
              <option value="registrada">Registradas</option>
              <option value="anulada">Anuladas</option>
            </select>
          </div>
          <div class="campo">
            <label for="filtro-desde">Desde</label>
            <input type="date" id="filtro-desde" />
          </div>
          <div class="campo">
            <label for="filtro-hasta">Hasta</label>
            <input type="date" id="filtro-hasta" />
          </div>
        </div>

        <div id="aviso" aria-live="polite"></div>
        <div id="listado"></div>
        <div id="paginacion"></div>
      </section>
    `,
  });

// Una venta anulada muestra la marca ANULADA con la fecha y el motivo (CONTRATO_API.md §5.11).
const estadoHtml = (venta) => {
  if (venta.estado !== 'anulada') return '<span class="insignia insignia-ok">Registrada</span>';
  const anulacion = venta.anulacion;
  const detalle = anulacion
    ? `<br><span class="texto-suave">${esc(fechaHora(anulacion.en))} · ${esc(anulacion.motivo)}</span>`
    : '';
  // Todo dentro de un solo <span>: en la vista de tarjetas la celda reparte sus hijos en fila.
  return `<span><span class="insignia insignia-agotado">ANULADA</span>${detalle}</span>`;
}; 

// El vendedor solo se muestra al administrador: el empleado solo ve sus propias ventas.
const columnas = () => [
  { titulo: 'Número', celda: (venta) => `<strong>${esc(venta.numero)}</strong>` },
  { titulo: 'Fecha', celda: (venta) => esc(fechaHora(venta.creadoEn)) },
  {
    titulo: 'Cliente',
    celda: (venta) => (venta.cliente ? esc(venta.cliente.nombre) : '<span class="texto-suave">Consumidor final</span>'),
  },
  ...(estado.verTodas
    ? [{ titulo: 'Vendedor', celda: (venta) => (venta.vendedor ? esc(venta.vendedor.nombre) : '—') }]
    : []),
  { titulo: 'Pago', celda: (venta) => esc(MEDIOS_DE_PAGO[venta.medioPago] ?? venta.medioPago) },
  { titulo: 'Total', clase: 'numero', celda: (venta) => esc(pesos.format(venta.total)) },
  { titulo: 'Estado', celda: estadoHtml },
  {
    titulo: 'Acciones',
    sinTitulo: true,
    clase: 'acciones',
    celda: (venta) => `
      <button class="btn btn-pequeno btn-secundario" type="button" data-accion="reimprimir" data-id="${venta.id}">Reimprimir</button>
      ${
        estado.puedeAnular && venta.estado === 'registrada'
          ? `<button class="btn btn-pequeno btn-peligro" type="button" data-accion="anular" data-id="${venta.id}">Anular</button>`
          : ''
      }`,
  },
];

function avisar(texto, tipo = 'exito') {
  const contenedor = $('#aviso');
  contenedor.innerHTML = texto
    ? `<p class="mensaje mensaje-${tipo}" role="${tipo === 'error' ? 'alert' : 'status'}">${esc(texto)}</p>`
    : '';
}

function pintarListado() {
  $('#listado').innerHTML = tablaHtml({
    titulo: 'Ventas',
    columnas: columnas(),
    filas: estado.ventas,
    vacio: 'No hay ventas que coincidan con la búsqueda o los filtros.',
  });
  $('#paginacion').innerHTML = paginacionHtml(estado.meta, 'ventas');
}

async function cargarVentas() {
  if (!esPantallaActual()) return;
  const vista = estado;

  if (vista.desde && vista.hasta && vista.desde > vista.hasta) {
    avisar('La fecha "Desde" no puede ser posterior a la fecha "Hasta".', 'error');
    return;
  }
  avisar('');

  const turno = ++vista.peticion; // si llega una respuesta vieja, se descarta
  const parametros = new URLSearchParams({
    pagina: String(vista.pagina),
    limite: String(VENTAS_POR_PAGINA),
  });
  if (vista.buscar) parametros.set('buscar', vista.buscar);
  if (vista.estadoVenta) parametros.set('estado', vista.estadoVenta);
  if (vista.desde) parametros.set('desde', vista.desde);
  if (vista.hasta) parametros.set('hasta', vista.hasta);

  try {
    const respuesta = await api(`/ventas?${parametros}`);
    if (vista !== estado || !esPantallaActual() || turno !== vista.peticion) return;
    // Si se vació la última página, se vuelve a la anterior.
    if (respuesta.data.length === 0 && respuesta.meta.total > 0 && vista.pagina > 1) {
      vista.pagina = Math.max(respuesta.meta.totalPaginas, 1);
      await cargarVentas();
      return;
    }
    vista.ventas = respuesta.data;
    vista.meta = respuesta.meta;
    pintarListado();
  } catch (error) {
    if (vista !== estado || !esPantallaActual() || turno !== vista.peticion) return;
    if (error.codigo !== 'NO_AUTENTICADO') avisar(mensajeDe(error), 'error');
  }
}

// T62: anular la venta completa (solo con ventas:anular). El motivo es obligatorio (5 a 255 caracteres).
function abrirAnulacion(venta) {
  abrirModal({
    contenedor: raiz,
    titulo: `Anular ${esc(venta.numero)}`,
    textoAccion: 'Anular venta',
    claseAccion: 'btn-peligro',
    cuerpo: `
      <p>Se anula la venta completa por ${esc(pesos.format(venta.total))}. Las unidades vuelven al inventario y la venta deja de contar en los totales. No se puede deshacer.</p>
      ${campo('motivo', 'Motivo de la anulación', '<textarea id="motivo" maxlength="255" rows="3"></textarea>')}
    `,
    alConfirmar: async (form) => {
      const motivo = form.querySelector('#motivo').value.trim();
      const mensaje = motivo.length < 5 ? 'El motivo debe tener entre 5 y 255 caracteres.' : '';
      if (!marcar(form, 'motivo', mensaje)) return '';
      await api(`/ventas/${venta.id}/anular`, { metodo: 'POST', cuerpo: { motivo } });
      return `Venta ${venta.numero} anulada correctamente.`;
    },
    alExito: async (texto) => {
      avisar(texto);
      await cargarVentas();
    },
  });
}

export function mostrarVentasHistorial(contenedor, usuario) {
  raiz = contenedor;
  estado = {
    buscar: '',
    estadoVenta: '',
    desde: '',
    hasta: '',
    pagina: 1,
    peticion: 0,
    ventas: [],
    verTodas: usuario.permisos?.includes('ventas:ver_todas') ?? false,
    puedeAnular: usuario.permisos?.includes('ventas:anular') ?? false,
    meta: { total: 0, pagina: 1, limite: VENTAS_POR_PAGINA, totalPaginas: 0 },
  };
  raiz.innerHTML = plantilla(usuario);
  activarCascaron(raiz);

  // Búsqueda con espera: no se consulta en cada tecla.
  let temporizador;
  $('#buscar').addEventListener('input', (evento) => {
    clearTimeout(temporizador);
    const vista = estado;
    temporizador = setTimeout(() => {
      if (vista !== estado || !esPantallaActual()) return;
      vista.buscar = evento.target.value.trim();
      vista.pagina = 1;
      cargarVentas();
    }, ESPERA_BUSQUEDA_MS);
  });

  $('#filtro-estado').addEventListener('change', (evento) => {
    estado.estadoVenta = evento.target.value;
    estado.pagina = 1;
    cargarVentas();
  });
  $('#filtro-desde').addEventListener('change', (evento) => {
    estado.desde = evento.target.value;
    estado.pagina = 1;
    cargarVentas();
  });
  $('#filtro-hasta').addEventListener('change', (evento) => {
    estado.hasta = evento.target.value;
    estado.pagina = 1;
    cargarVentas();
  });

  $('#listado').addEventListener('click', async (evento) => {
    const boton = evento.target.closest('button[data-accion]');
    if (!boton) return;

    if (boton.dataset.accion === 'anular') {
      const venta = estado.ventas.find((item) => item.id === Number(boton.dataset.id));
      if (venta) abrirAnulacion(venta);
      return;
    }

    boton.disabled = true;
    try {
      const respuesta = await api(`/ventas/${boton.dataset.id}`);
      imprimirTirilla(respuesta.data);
    } catch (error) {
      if (error.codigo !== 'NO_AUTENTICADO') avisar(mensajeDe(error), 'error');
    } finally {
      boton.disabled = false;
    }
  });

  activarPaginacion($('#paginacion'), (numero) => {
    estado.pagina = numero;
    cargarVentas();
  });

  pintarListado();
  cargarVentas();
}