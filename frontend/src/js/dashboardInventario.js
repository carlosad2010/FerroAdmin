import { api, ErrorApi } from './api.js';
import { esc, icono, precio as precioCOP } from './componentes/formato.js';
import { tablaHtml, paginacionHtml, activarPaginacion } from './componentes/tabla.js';

// Tabla de inventario del Dashboard (T58, CONTRATO_API.md §1.2 y §5.5).
// Una vista rápida del inventario: filtros por estado del stock (T32), del
// producto con menos unidades al que tiene más (lo urgente primero), paginada
// con la tabla compartida (T35) y con un enlace a la pantalla completa.
// Es de solo lectura: crear, editar y ajustar stock se hacen en #/inventario.
//
// Vive en su propio archivo para que dashboard.js solo tenga que llamarla.

const PRODUCTOS_POR_PAGINA = 8;

// Filtros rápidos: valor del parámetro `estado` de GET /api/productos (T32).
const FILTROS = [
  { estado: '', texto: 'Todos' },
  { estado: 'disponible', texto: 'Disponibles' },
  { estado: 'bajo', texto: 'Stock bajo' },
  { estado: 'agotado', texto: 'Agotados' },
];

const VACIO = {
  '': 'Todavía no hay productos en el inventario.',
  disponible: 'No hay productos disponibles (con 6 unidades o más).',
  bajo: 'No hay productos con stock bajo. ¡Todo en orden!',
  agotado: 'No hay productos agotados. ¡Todo en orden!',
};

// La insignia sale del `estado` que calcula la API (agotado = 0, bajo = 1 a 5, disponible = 6 o más).
const INSIGNIAS = {
  disponible: '<span class="insignia insignia-ok">Disponible</span>',
  bajo: '<span class="insignia insignia-bajo">Stock bajo</span>',
  agotado: '<span class="insignia insignia-agotado">Agotado</span>',
};

const COLUMNAS = [
  { titulo: 'Producto', celda: (p) => `<strong>${esc(p.nombre)}</strong>` },
  { titulo: 'Categoría', celda: (p) => (p.categoria ? esc(p.categoria.nombre) : 'Sin categoría') },
  { titulo: 'Precio', clase: 'numero', celda: (p) => esc(precioCOP(p.precio)) },
  { titulo: 'Stock', clase: 'numero', celda: (p) => p.stock },
  { titulo: 'Estado', celda: (p) => INSIGNIAS[p.estado] ?? '' },
];

const puede = (usuario, permiso) => Array.isArray(usuario?.permisos) && usuario.permisos.includes(permiso);

const filtrosHtml = (activo) => `
  <div class="dashboard-filtros" role="group" aria-label="Filtrar por estado del stock">
    ${FILTROS.map(
      (f) => `
        <button class="btn btn-pequeno ${f.estado === activo ? 'btn-primario' : 'btn-secundario'}" type="button"
          data-estado="${f.estado}" aria-pressed="${f.estado === activo}">${esc(f.texto)}</button>`
    ).join('')}
  </div>`;

/**
 * Pinta la tabla dentro de #dashboard-inventario. Si el usuario no puede ver
 * productos (productos:ver), el espacio queda vacío y no ocupa lugar.
 */
export function mostrarInventarioDashboard(raiz, usuario) {
  const espacio = raiz.querySelector('#dashboard-inventario');
  if (!espacio || !puede(usuario, 'productos:ver')) return;

  // Estado propio de esta tabla. Cada visita al Dashboard empieza de cero.
  const vista = { estado: '', pagina: 1, carga: 0 };

  espacio.innerHTML = `
    <section class="tarjeta seccion" aria-labelledby="t-dashboard-inventario">
      <div class="seccion-cabecera">
        <h2 id="t-dashboard-inventario">Inventario</h2>
        <a class="btn btn-secundario btn-pequeno" href="#/inventario">Ver inventario completo ${icono('i-flecha', 'icono-sm')}</a>
      </div>
      <div data-filtros>${filtrosHtml(vista.estado)}</div>
      <div data-listado aria-live="polite"></div>
      <div data-paginacion></div>
    </section>`;

  const seccion = espacio.querySelector('section');
  const filtros = espacio.querySelector('[data-filtros]');
  const listado = espacio.querySelector('[data-listado]');
  const paginacion = espacio.querySelector('[data-paginacion]');

  async function cargar() {
    const carga = ++vista.carga;
    seccion.setAttribute('aria-busy', 'true');
    if (!listado.querySelector('table')) listado.innerHTML = '<p class="texto-suave">Cargando inventario…</p>';

    const parametros = new URLSearchParams({
      pagina: vista.pagina,
      limite: PRODUCTOS_POR_PAGINA,
      orden: 'stock',
      direccion: 'asc',
    });
    if (vista.estado) parametros.set('estado', vista.estado);

    try {
      const { data, meta } = await api(`/productos?${parametros}`);
      // Respuesta vieja (se cambió de filtro o de página) o el usuario ya se fue del Dashboard.
      if (carga !== vista.carga || !espacio.isConnected) return;

      // Si la página pedida ya no existe (se vendió o borró algo), se va a la última.
      if (data.length === 0 && meta.total > 0 && vista.pagina > 1) {
        vista.pagina = Math.max(meta.totalPaginas, 1);
        cargar();
        return;
      }

      listado.innerHTML = tablaHtml({
        titulo: 'Inventario del Dashboard, del producto con menos stock al que tiene más',
        columnas: COLUMNAS,
        filas: data,
        vacio: VACIO[vista.estado],
      });
      paginacion.innerHTML = data.length === 0 ? '' : paginacionHtml(meta, 'productos');
    } catch (error) {
      if (carga !== vista.carga || !espacio.isConnected) return;
      if (error.codigo === 'NO_AUTENTICADO') return; // api.js ya lleva al login
      const mensaje = error instanceof ErrorApi ? error.message : 'Ocurrió un error inesperado.';
      listado.innerHTML = `
        <p class="mensaje mensaje-error" role="alert">${esc(mensaje)}</p>
        <button class="btn btn-secundario" type="button" data-reintentar>Reintentar</button>`;
      paginacion.innerHTML = '';
    } finally {
      if (carga === vista.carga) seccion.setAttribute('aria-busy', 'false');
    }
  }

  // Un solo listener por contenedor: los botones se pueden repintar las veces que sea.
  filtros.addEventListener('click', (evento) => {
    const boton = evento.target.closest('button[data-estado]');
    if (!boton || boton.dataset.estado === vista.estado) return;
    vista.estado = boton.dataset.estado;
    vista.pagina = 1;
    filtros.innerHTML = filtrosHtml(vista.estado);
    filtros.querySelector(`[data-estado="${vista.estado}"]`).focus(); // el foco no se pierde al repintar
    cargar();
  });

  listado.addEventListener('click', (evento) => {
    if (evento.target.closest('[data-reintentar]')) cargar();
  });

  activarPaginacion(paginacion, (pagina) => {
    vista.pagina = pagina;
    cargar();
  });

  cargar();
}
