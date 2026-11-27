import { api, ErrorApi } from '../api.js';
import { esc, icono } from './formato.js';

// Campana de alertas del encabezado (T47, CONTRATO_API.md §1.2 y §5.14).
// El número suma los productos con stock bajo (1 a 5 unidades) y los agotados (0), tal como los
// cuenta GET /api/dashboard/resumen (T31). Al abrirla se ven los productos de cada grupo,
// con GET /api/productos?estado=... (T32). Sin alertas, la campana no muestra número.
// Sigue el patrón del menú de la cuenta (cuenta.js): se cierra con Esc, al tocar fuera o al
// llevar el foco a otra parte, y el foco vuelve al botón.

const FILAS_POR_GRUPO = 5;

const unidades = (cantidad) => (cantidad === 1 ? '1 unidad' : `${cantidad} unidades`);
const textoContador = (total) => (total > 99 ? '99+' : String(total));

const nombreBoton = (total) =>
  total === null
    ? 'Alertas de stock'
    : total === 0
      ? 'Alertas de stock: sin alertas'
      : `Alertas de stock: ${total} ${total === 1 ? 'producto' : 'productos'}`;

// Un grupo de la lista: su título con el total y hasta cinco productos.
const grupoHtml = (titulo, total, productos, mostrarUnidades) => {
  if (total === 0) return '';
  const filas = productos
    .map(
      (producto) => `
        <li>
          <a class="alertas-fila" href="#/inventario">
            <span class="alertas-nombre">${esc(producto.nombre)}</span>
            ${mostrarUnidades ? `<span class="alertas-detalle">${unidades(producto.stock)}</span>` : ''}
          </a>
        </li>`
    )
    .join('');
  const restantes = total - productos.length;
  return `
    <section class="alertas-grupo" aria-label="${esc(titulo)}">
      <h3>${esc(titulo)} <span class="alertas-total">${total}</span></h3>
      <ul class="alertas-lista">${filas}</ul>
      ${restantes > 0 ? `<p class="alertas-mas">Y ${restantes} más</p>` : ''}
    </section>`;
};

const pieHtml = '<a class="alertas-pie" href="#/inventario">Ver inventario</a>';

/**
 * Convierte el espacio `[data-alertas]` del encabezado en la campana con su menú.
 * Si la pantalla no lo trae (el usuario no puede ver el Dashboard), no hace nada.
 */
export function activarCampana(contenedor) {
  const bloque = contenedor.querySelector('[data-alertas]');
  if (!bloque) return;

  const boton = document.createElement('button');
  boton.type = 'button';
  boton.className = 'alertas-boton';
  boton.setAttribute('aria-haspopup', 'true');
  boton.setAttribute('aria-expanded', 'false');
  boton.setAttribute('aria-controls', 'menu-alertas');
  boton.setAttribute('aria-label', nombreBoton(null));
  boton.innerHTML = `${icono('i-campana')}<span class="alertas-contador" hidden></span>`;
  const contador = boton.querySelector('.alertas-contador');

  const menu = document.createElement('div');
  menu.className = 'cuenta-menu alertas-menu';
  menu.id = 'menu-alertas';
  menu.tabIndex = -1; // se le da el foco al abrir, para que la lectura empiece ahí
  menu.setAttribute('role', 'region');
  menu.setAttribute('aria-label', 'Alertas de stock');

  bloque.classList.add('alertas');
  bloque.append(boton, menu);

  const abierto = () => boton.getAttribute('aria-expanded') === 'true';

  // El número sobre la campana. Con 0 (o sin dato) no se muestra.
  const pintarContador = (total) => {
    contador.textContent = total ? textoContador(total) : '';
    contador.hidden = !total;
    boton.setAttribute('aria-label', nombreBoton(total));
  };

  // ---------- Al cargar la pantalla: solo el número ----------
  let carga = 0; // número de la última consulta: si llega una respuesta vieja, se descarta
  (async () => {
    const mia = ++carga;
    try {
      const { data } = await api('/dashboard/resumen');
      if (mia === carga && bloque.isConnected) pintarContador(data.stockBajo + data.agotados);
    } catch {
      // Sin número: la campana sigue ahí, y al abrirla se vuelve a intentar.
    }
  })();

  // ---------- Al abrirla: el número y la lista, siempre al día ----------
  const cargarLista = async () => {
    const mia = ++carga;
    menu.setAttribute('aria-busy', 'true');
    menu.innerHTML = '<p class="alertas-estado">Cargando alertas…</p>';
    try {
      const [resumen, agotados, bajos] = await Promise.all([
        api('/dashboard/resumen'),
        api(`/productos?estado=agotado&orden=nombre&direccion=asc&limite=${FILAS_POR_GRUPO}`),
        api(`/productos?estado=bajo&orden=stock&direccion=asc&limite=${FILAS_POR_GRUPO}`),
      ]);
      if (mia !== carga || !bloque.isConnected) return;

      const { stockBajo, agotados: totalAgotados } = resumen.data;
      pintarContador(stockBajo + totalAgotados);
      menu.innerHTML =
        stockBajo + totalAgotados === 0
          ? '<p class="alertas-estado">Todo en orden. No hay productos con stock bajo ni agotados.</p>'
          : `${grupoHtml('Agotados', totalAgotados, agotados.data, false)}${grupoHtml('Stock bajo', stockBajo, bajos.data, true)}${pieHtml}`;
    } catch (error) {
      if (mia !== carga || !bloque.isConnected) return;
      if (error.codigo === 'NO_AUTENTICADO') return; // api.js ya lleva al login
      const mensaje = error instanceof ErrorApi ? error.message : 'Ocurrió un error inesperado.';
      menu.innerHTML = `
        <p class="alertas-estado alertas-error" role="alert">${esc(mensaje)}</p>
        <button class="btn btn-secundario btn-pequeno alertas-reintentar" type="button" data-reintentar>Reintentar</button>`;
      menu.querySelector('[data-reintentar]').addEventListener('click', cargarLista);
    } finally {
      if (mia === carga) menu.setAttribute('aria-busy', 'false');
    }
  };

  const abrir = () => {
    boton.setAttribute('aria-expanded', 'true');
    menu.classList.add('abierto');
    menu.focus();
    cargarLista();
  };

  const cerrar = (devolverFoco = false) => {
    if (!abierto()) return;
    boton.setAttribute('aria-expanded', 'false');
    menu.classList.remove('abierto');
    if (devolverFoco) boton.focus();
  };

  boton.addEventListener('click', () => (abierto() ? cerrar() : abrir()));

  // Tocar un producto o "Ver inventario" lleva a esa pantalla: el menú se cierra.
  menu.addEventListener('click', (evento) => {
    if (evento.target.closest('a')) cerrar();
  });

  bloque.addEventListener('keydown', (evento) => {
    if (evento.key === 'Escape') cerrar(true);
  });

  // Clic o foco fuera del bloque: se cierra. Si la pantalla ya no está, se deja de escuchar.
  const fuera = (evento) => {
    if (!bloque.isConnected) {
      document.removeEventListener('click', fuera);
      document.removeEventListener('focusin', fuera);
      return;
    }
    if (!bloque.contains(evento.target)) cerrar();
  };
  document.addEventListener('click', fuera);
  document.addEventListener('focusin', fuera);
}