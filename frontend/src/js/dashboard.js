import { cascaronHtml, activarCascaron, opcionesDelMenu } from './componentes/cascaron.js';
import { api, ErrorApi } from './api.js';
import { esc, icono, fechaRelativa, fechaCorta } from './componentes/formato.js';
import { mostrarInventarioDashboard } from './dashboardInventario.js'; // T58
import { mostrarStockBajoDashboard } from './dashboardStockBajo.js'; // T46
import { mostrarVentasDashboard } from './dashboardVentas.js'; // T61

// Pantalla de inicio #/dashboard (T33, CONTRATO_API.md §1.2).
// La T33 deja la ruta, el cascarón y los espacios donde las siguientes tareas
// pintan sus piezas; cada espacio está vacío hasta que su tarea lo llene:
//   #dashboard-resumen     → T45 tarjetas de resumen (usa GET /api/dashboard/resumen, T31)
//   #dashboard-stock-bajo  → T46 panel "Stock bajo" (GET /api/productos?estado=bajo, T32)
//   #dashboard-actividad   → T59 actividad reciente (GET /api/actividad, T40)
//   #dashboard-ventas      → T61 ventas y ranking (T60)
//   #dashboard-inventario  → T58 tabla de inventario
// Mientras tanto, la pantalla muestra accesos directos a lo que el usuario puede abrir.

const primerNombre = (nombre) => (nombre ?? '').trim().split(/\s+/)[0] ?? '';

const accesosHtml = (usuario) => {
  const opciones = opcionesDelMenu(usuario)
    .flatMap(({ opciones }) => opciones)
    .filter((opcion) => opcion.ruta !== '/dashboard');
  if (opciones.length === 0) return '';

  return `
    <section class="tarjeta seccion" aria-labelledby="t-accesos">
      <div class="seccion-cabecera"><h2 id="t-accesos">Accesos directos</h2></div>
      <ul class="dashboard-accesos">
        ${opciones
          .map(
            (opcion) => `
              <li><a class="btn btn-secundario" href="#${opcion.ruta}">${icono(opcion.icono)}${esc(opcion.texto)}</a></li>`
          )
          .join('')}
      </ul>
    </section>`;
};

const contenido = (usuario) => `
  <div class="cabecera-pagina">
    <h1>Dashboard</h1>
    <p>Hola, ${esc(primerNombre(usuario.nombre))}. Este es el resumen de tu ferretería.</p>
  </div>

  <div class="dashboard-espacio" id="dashboard-resumen"></div>
  <div class="dashboard-columnas">
    <div class="dashboard-espacio" id="dashboard-stock-bajo"></div>
    <div class="dashboard-espacio" id="dashboard-actividad"></div>
  </div>
  <div class="dashboard-espacio" id="dashboard-ventas"></div>
  <div class="dashboard-espacio" id="dashboard-inventario"></div>

  ${accesosHtml(usuario)}
`;

// ---------- Tarjetas de resumen (T45, CONTRATO_API.md §5.14) ----------

// Los números con puntos de miles ("1.250"). Si todavía no hay dato, un guion.
const numero = (valor) => (Number.isInteger(valor) ? valor.toLocaleString('es-CO') : '—');

// "7 agotados", "1 agotado" o "Sin agotados"
const textoAgotados = (agotados) => {
  if (!Number.isInteger(agotados)) return '';
  if (agotados === 0) return 'Sin agotados';
  return `${numero(agotados)} ${agotados === 1 ? 'agotado' : 'agotados'}`;
};

const tarjetaHtml = ({ nombreIcono, claseIcono = '', etiqueta, valor, detalle = '' }) => `
  <div class="indicador">
    <span class="indicador-icono ${claseIcono}" aria-hidden="true">${icono(nombreIcono)}</span>
    <div>
      <p class="indicador-etiqueta">${esc(etiqueta)}</p>
      <p class="indicador-valor">${valor}</p>
      ${detalle}
    </div>
  </div>`;

// Las tres tarjetas. Con `resumen` en null (mientras carga) muestran un guion.
const tarjetasHtml = (resumen = null) => {
  const agotados = resumen?.agotados;
  const detalleAgotados = Number.isInteger(agotados)
    ? `<p class="indicador-detalle${agotados > 0 ? ' indicador-detalle-alerta' : ''}">${textoAgotados(agotados)}</p>`
    : '';
  return `
    <div class="indicadores">
      ${tarjetaHtml({ nombreIcono: 'i-caja', etiqueta: 'Total de productos', valor: numero(resumen?.totalProductos) })}
      ${tarjetaHtml({ nombreIcono: 'i-ok', claseIcono: 'indicador-icono-ok', etiqueta: 'En stock', valor: numero(resumen?.enStock) })}
      ${tarjetaHtml({ nombreIcono: 'i-alerta', claseIcono: 'indicador-icono-aviso', etiqueta: 'Stock bajo', valor: numero(resumen?.stockBajo), detalle: detalleAgotados })}
    </div>`;
};

const seccionResumenHtml = (cuerpo, ocupado = false) => `
  <section aria-labelledby="t-resumen" aria-busy="${ocupado}">
    <h2 id="t-resumen" class="sr-only">Resumen del inventario</h2>
    ${cuerpo}
  </section>`;

let cargaResumen = 0; // número de la última carga: si llega una respuesta vieja, se descarta

async function cargarResumen(raiz) {
  const espacio = raiz.querySelector('#dashboard-resumen');
  if (!espacio) return;
  const carga = ++cargaResumen;
  espacio.innerHTML = seccionResumenHtml(tarjetasHtml(), true); // mientras carga: guiones

  try {
    const { data } = await api('/dashboard/resumen');
    if (carga !== cargaResumen || !espacio.isConnected) return; // el usuario ya se fue a otra pantalla
    espacio.innerHTML = seccionResumenHtml(tarjetasHtml(data));
  } catch (error) {
    if (carga !== cargaResumen || !espacio.isConnected) return;
    if (error.codigo === 'NO_AUTENTICADO') return; // api.js ya lleva al login
    const mensaje = error instanceof ErrorApi ? error.message : 'Ocurrió un error inesperado.';
    espacio.innerHTML = `
      <section class="tarjeta seccion" aria-labelledby="t-resumen">
        <h2 id="t-resumen" class="sr-only">Resumen del inventario</h2>
        <p class="mensaje mensaje-error" role="alert">${esc(mensaje)}</p>
        <button class="btn btn-secundario" type="button" data-reintentar>Reintentar</button>
      </section>`;
    espacio.querySelector('[data-reintentar]').addEventListener('click', () => cargarResumen(raiz));
  }
}
// ---------- Actividad reciente (T59, CONTRATO_API.md §5.14) ----------

const EVENTOS_A_MOSTRAR = 5;

// El color del punto según el tipo de evento: verde = salió bien, rojo = se deshizo o se canceló,
// ámbar = cambios de stock y de usuarios, azul = el resto. Los tipos son los del §5.14.
const TONO_ACTIVIDAD = {
  venta_registrada: 'ok',
  venta_anulada: 'error',
  pedido_creado: 'info',
  pedido_enviado: 'info',
  pedido_cancelado: 'error',
  pedido_cerrado: 'ok',
  ingreso_registrado: 'ok',
  ingreso_anulado: 'error',
  producto_creado: 'info',
  producto_editado: 'info',
  producto_inactivado: 'error',
  stock_ajustado: 'aviso',
  usuario_rol_cambiado: 'aviso',
  usuario_estado_cambiado: 'aviso',
  solicitud_admin: 'aviso',
};

// Un evento: el punto de color, lo que pasó y, debajo, quién lo hizo y cuándo ("hace 5 minutos").
const eventoHtml = (evento) => `
  <li class="actividad-item">
    <span class="actividad-punto actividad-punto-${TONO_ACTIVIDAD[evento.tipo] ?? 'info'}" aria-hidden="true"></span>
    <div>
      <p class="actividad-texto">${esc(evento.descripcion)}</p>
      <p class="actividad-meta">${esc(evento.usuario?.nombre ?? 'Sistema')} · <time datetime="${esc(evento.creadoEn)}" title="${esc(fechaCorta(evento.creadoEn))}">${esc(fechaRelativa(evento.creadoEn))}</time></p>
    </div>
  </li>`;

const seccionActividadHtml = (cuerpo, ocupado = false) => `
  <section class="tarjeta seccion" aria-labelledby="t-actividad" aria-busy="${ocupado}">
    <div class="seccion-cabecera"><h2 id="t-actividad">Actividad reciente</h2></div>
    ${cuerpo}
  </section>`;

let cargaActividad = 0; // número de la última carga: si llega una respuesta vieja, se descarta

async function cargarActividad(raiz) {
  const espacio = raiz.querySelector('#dashboard-actividad');
  if (!espacio) return;
  const carga = ++cargaActividad;
  espacio.innerHTML = seccionActividadHtml('<p class="texto-suave">Cargando actividad…</p>', true);

  try {
    const { data } = await api(`/actividad?limite=${EVENTOS_A_MOSTRAR}`);
    if (carga !== cargaActividad || !espacio.isConnected) return; // el usuario ya se fue a otra pantalla
    espacio.innerHTML = seccionActividadHtml(
      data.length === 0
        ? '<p class="texto-suave">Todavía no hay actividad. Aquí aparecerán las ventas, los pedidos y los ingresos que se vayan registrando.</p>'
        : `<ul class="actividad-lista">${data.map(eventoHtml).join('')}</ul>`
    );
  } catch (error) {
    if (carga !== cargaActividad || !espacio.isConnected) return;
    if (error.codigo === 'NO_AUTENTICADO') return; // api.js ya lleva al login
    const mensaje = error instanceof ErrorApi ? error.message : 'Ocurrió un error inesperado.';
    espacio.innerHTML = seccionActividadHtml(`
      <p class="mensaje mensaje-error" role="alert">${esc(mensaje)}</p>
      <button class="btn btn-secundario" type="button" data-reintentar>Reintentar</button>`);
    espacio.querySelector('[data-reintentar]').addEventListener('click', () => cargarActividad(raiz));
  }
}
export function mostrarDashboard(raiz, usuario) {
  raiz.innerHTML = cascaronHtml({
    usuario,
    rutaActual: '/dashboard',
    buscador: null,
    contenido: contenido(usuario),
  });
  cargarResumen(raiz);
  activarCascaron(raiz);
  cargarActividad(raiz);
  mostrarStockBajoDashboard(raiz, usuario); // T46: panel Stock bajo
  mostrarInventarioDashboard(raiz, usuario); // T58: tabla de inventario
  mostrarVentasDashboard(raiz, usuario); // T61: ventas y ranking
}