import { api, ErrorApi } from './api.js';
import { esc, icono } from './componentes/formato.js';
import { tablaHtml } from './componentes/tabla.js';

// Panel "Ventas y ranking" del Dashboard (T61, CONTRATO_API.md §5.14).
// Usa GET /api/dashboard/ventas (T60): total vendido, número de ventas, ticket promedio,
// ventas anuladas y el ranking de los 5 primeros. El empleado recibe solo sus totales,
// pero sí el ranking. El administrador puede filtrar por empleado (usuarioId).
// Vive en su propio archivo, como los otros paneles del Dashboard,
// para que dashboard.js solo tenga que llamarlo.

const pesos = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 });
const entero = (valor) => (Number.isFinite(valor) ? valor.toLocaleString('es-CO') : '—');
const dinero = (valor) => (Number.isFinite(valor) ? pesos.format(valor) : '—');
const fecha = (iso) => (iso ? iso.split('-').reverse().join('/') : '');

const EMPLEADOS_POR_PAGINA = 20; // el mismo límite que usa la pantalla de Gestión

const PERIODOS = [
  { valor: 'hoy', texto: 'Hoy' },
  { valor: '7dias', texto: 'Últimos 7 días' },
  { valor: 'mes', texto: 'Este mes' },
  { valor: 'rango', texto: 'Rango de fechas' },
];

// Las fechas del contrato son de la hora de Colombia (igual que Perú), formato AAAA-MM-DD.
const hoyColombia = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(new Date());

const restarDias = (iso, dias) => {
  const dia = new Date(`${iso}T00:00:00Z`);
  dia.setUTCDate(dia.getUTCDate() - dias);
  return dia.toISOString().slice(0, 10);
};

const primeroDelMes = (iso) => `${iso.slice(0, 8)}01`;

// Convierte lo que eligió la persona en las fechas que pide la API.
// Devuelve { desde, hasta } o, si algo falta o está mal, { mensaje, error }.
function rangoDe({ periodo, desde, hasta }) {
  const hoy = hoyColombia();
  if (periodo === 'hoy') return { desde: hoy, hasta: hoy };
  if (periodo === '7dias') return { desde: restarDias(hoy, 6), hasta: hoy };
  if (periodo === 'mes') return { desde: primeroDelMes(hoy), hasta: hoy };
  if (!desde || !hasta) return { mensaje: 'Elige las fechas "Desde" y "Hasta".', error: false };
  if (desde > hasta) return { mensaje: 'La fecha "Desde" no puede ser posterior a la fecha "Hasta".', error: true };
  return { desde, hasta };
}

const COLUMNAS = [
  { titulo: 'Puesto', celda: (fila) => (fila.posicion === 1 ? '<span class="insignia insignia-ok">1.º</span>' : `${fila.posicion}.º`) },
  { titulo: 'Empleado', celda: (fila) => (fila.posicion === 1 ? `<strong>${esc(fila.nombre)}</strong>` : esc(fila.nombre)) },
  { titulo: 'Ventas', clase: 'numero', celda: (fila) => entero(fila.numeroVentas) },
  { titulo: 'Total', clase: 'numero', celda: (fila) => dinero(fila.total) },
];

const indicadorHtml = ({ nombreIcono, claseIcono = '', etiqueta, valor }) => `
  <div class="indicador">
    <span class="indicador-icono ${claseIcono}" aria-hidden="true">${icono(nombreIcono)}</span>
    <div>
      <p class="indicador-etiqueta">${esc(etiqueta)}</p>
      <p class="indicador-valor">${valor}</p>
    </div>
  </div>`;

const totalesHtml = (datos) => `
    <div class="indicadores indicadores-ventas">
    ${indicadorHtml({ nombreIcono: 'i-pedido', etiqueta: 'Total vendido', valor: dinero(datos?.totalVentas) })}
    ${indicadorHtml({ nombreIcono: 'i-ok', claseIcono: 'indicador-icono-ok', etiqueta: 'Número de ventas', valor: entero(datos?.numeroVentas) })}
    ${indicadorHtml({ nombreIcono: 'i-caja', etiqueta: 'Ticket promedio', valor: dinero(datos?.ticketPromedio) })}
    ${indicadorHtml({ nombreIcono: 'i-alerta', claseIcono: 'indicador-icono-aviso', etiqueta: 'Ventas anuladas', valor: entero(datos?.ventasAnuladas) })}
  </div>`;

const cuerpoHtml = (datos) => `
  <p class="texto-suave">Del ${esc(fecha(datos.periodo?.desde))} al ${esc(fecha(datos.periodo?.hasta))}</p>
  ${totalesHtml(datos)}
  ${tablaHtml({
    titulo: 'Los 5 primeros por total vendido',
    columnas: COLUMNAS,
    filas: datos.ranking ?? [],
    vacio: 'Todavía no hay ventas en este periodo.',
  })}`;

// El filtro de empleado solo se dibuja para el administrador (verEmpleados).
// La tarjeta y los filtros se dibujan una sola vez; solo cambia #ventas-resultado.
const seccionHtml = (verEmpleados) => `
  <section class="tarjeta seccion" aria-labelledby="t-ventas">
    <div class="seccion-cabecera"><h2 id="t-ventas">Ventas y ranking</h2></div>

    <div class="herramientas herramientas-ventas">
      <div class="campo">
        <label for="ventas-periodo">Periodo</label>
        <select id="ventas-periodo">
          ${PERIODOS.map((p) => `<option value="${p.valor}"${p.valor === 'mes' ? ' selected' : ''}>${p.texto}</option>`).join('')}
        </select>
      </div>
      ${
        verEmpleados
          ? `<div class="campo" id="ventas-campo-empleado" style="display: none">
        <label for="ventas-empleado">Empleado</label>
        <select id="ventas-empleado">
          <option value="">Todos los empleados</option>
        </select>
      </div>`
          : ''
      }
      <div class="campo" id="ventas-campo-desde" style="display: none">
        <label for="ventas-desde">Desde</label>
        <input type="date" id="ventas-desde" />
      </div>
      <div class="campo" id="ventas-campo-hasta" style="display: none">
        <label for="ventas-hasta">Hasta</label>
        <input type="date" id="ventas-hasta" />
      </div>
    </div>

    <div id="ventas-resultado" aria-live="polite"></div>
  </section>`;

let carga = 0; // número de la última carga: si llega una respuesta vieja, se descarta
let filtros = { periodo: 'mes', desde: '', hasta: '', usuarioId: '' };

async function cargarResultado(raiz) {
  const resultado = raiz.querySelector('#ventas-resultado');
  if (!resultado) return;

  const rango = rangoDe(filtros);
  const turno = ++carga;
  if (rango.mensaje) {
    resultado.innerHTML = rango.error
      ? `<p class="mensaje mensaje-error" role="alert">${esc(rango.mensaje)}</p>`
      : `<p class="texto-suave">${esc(rango.mensaje)}</p>`;
    return;
  }

  const parametros = new URLSearchParams(rango);
  if (filtros.usuarioId) parametros.set('usuarioId', filtros.usuarioId);

  resultado.setAttribute('aria-busy', 'true');
  resultado.innerHTML = '<p class="texto-suave">Cargando ventas…</p>';

  try {
    const { data } = await api(`/dashboard/ventas?${parametros}`);
    if (turno !== carga || !resultado.isConnected) return; // el usuario ya se fue a otra pantalla
    resultado.setAttribute('aria-busy', 'false');
    resultado.innerHTML = cuerpoHtml(data);
  } catch (error) {
    if (turno !== carga || !resultado.isConnected) return;
    if (error.codigo === 'NO_AUTENTICADO') return; // api.js ya lleva al login
    const mensaje = error instanceof ErrorApi ? error.message : 'Ocurrió un error inesperado.';
    resultado.setAttribute('aria-busy', 'false');
    resultado.innerHTML = `
      <p class="mensaje mensaje-error" role="alert">${esc(mensaje)}</p>
      <button class="btn btn-secundario" type="button" data-reintentar>Reintentar</button>`;
    resultado.querySelector('[data-reintentar]').addEventListener('click', () => cargarResultado(raiz));
  }
}

// Trae todos los usuarios, página por página (GET /api/usuarios, T51; solo administradores).
async function cargarEmpleados() {
  const empleados = [];
  let pagina = 1;
  let totalPaginas = 1;
  do {
    const parametros = new URLSearchParams({ pagina, limite: EMPLEADOS_POR_PAGINA });
    const { data, meta } = await api(`/usuarios?${parametros}`);
    empleados.push(...data);
    totalPaginas = meta?.totalPaginas ?? 1;
    pagina += 1;
  } while (pagina <= totalPaginas);
  return empleados;
}

// Si dos usuarios se llaman igual, se agrega el correo para poder distinguirlos.
function etiquetaEmpleado(empleado, nombresRepetidos) {
  const repetido = nombresRepetidos.has(empleado.nombre.trim().toLowerCase());
  return `${empleado.nombre}${repetido ? ` · ${empleado.email}` : ''}${empleado.activo ? '' : ' (inactivo)'}`;
}

export function mostrarVentasDashboard(raiz, usuario) {
  const espacio = raiz.querySelector('#dashboard-ventas');
  if (!espacio || !usuario?.permisos?.includes('dashboard:ver')) return;

  const permisos = usuario.permisos;
  const verEmpleados = permisos.includes('ventas:ver_todas') && permisos.includes('usuarios:gestionar');

  filtros = { periodo: 'mes', desde: '', hasta: '', usuarioId: '' };
  espacio.innerHTML = seccionHtml(verEmpleados);

  const $ = (selector) => espacio.querySelector(selector);

  $('#ventas-periodo').addEventListener('change', (evento) => {
    filtros.periodo = evento.target.value;
    const conRango = filtros.periodo === 'rango';
    $('#ventas-campo-desde').style.display = conRango ? '' : 'none';
    $('#ventas-campo-hasta').style.display = conRango ? '' : 'none';
    if (conRango && !filtros.desde) {
      // Al abrir "Rango de fechas" se parte del mes actual, para que haya resultado de inmediato.
      const hoy = hoyColombia();
      filtros.desde = primeroDelMes(hoy);
      filtros.hasta = hoy;
      $('#ventas-desde').value = filtros.desde;
      $('#ventas-hasta').value = filtros.hasta;
    }
    cargarResultado(raiz);
  });
  $('#ventas-desde').addEventListener('change', (evento) => {
    filtros.desde = evento.target.value;
    cargarResultado(raiz);
  });
  $('#ventas-hasta').addEventListener('change', (evento) => {
    filtros.hasta = evento.target.value;
    cargarResultado(raiz);
  });

  if (verEmpleados) {
    $('#ventas-empleado').addEventListener('change', (evento) => {
      filtros.usuarioId = evento.target.value;
      cargarResultado(raiz);
    });
    // El filtro aparece cuando llega la lista; si no llega, el panel funciona igual sin él.
     cargarEmpleados()
      .then((empleados) => {
        if (!espacio.isConnected) return;
        const vistos = new Set();
        const repetidos = new Set();
        empleados.forEach((e) => {
          const nombre = e.nombre.trim().toLowerCase();
          if (vistos.has(nombre)) repetidos.add(nombre);
          vistos.add(nombre);
        });
        $('#ventas-empleado').insertAdjacentHTML(
          'beforeend',
          empleados.map((e) => `<option value="${e.id}">${esc(etiquetaEmpleado(e, repetidos))}</option>`).join('')
        );
        $('#ventas-campo-empleado').style.display = '';
      })
      .catch(() => {});
  }

  cargarResultado(raiz);
}