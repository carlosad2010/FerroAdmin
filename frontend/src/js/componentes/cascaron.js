import { cerrarSesion } from '../auth.js';
import { activarMenuCuenta } from '../cuenta.js';
import { esc, icono } from './formato.js';
import { activarCampana } from './campana.js';

// Cascarón común de la aplicación interna (T33, CONTRATO_API.md §1.2):
// menú lateral con los grupos del contrato + barra superior con el buscador
// de la pantalla y el usuario. Antes cada pantalla (inventario.js, gestion.js)
// dibujaba su propia copia; ahora todas usan esta.
//
// El menú solo muestra lo que el usuario puede abrir, con los permisos de
// GET /api/auth/me. La seguridad real la pone el servidor.
//
// T34: en pantallas de menos de 1024 px el menú es un panel deslizante que se
// abre con el botón ☰ de la barra superior (foco atrapado, Esc o tocar fuera
// para cerrar, botones de 44 px). Desde 1024 px es el menú lateral fijo.

// Grupos del menú en el orden del §1.2. Cada pantalla nueva se agrega aquí
// cuando exista (ventas, ingresos…).
const MENU = [
  {
    grupo: 'General',
    opciones: [{ ruta: '/dashboard', texto: 'Dashboard', icono: 'i-panel', permiso: 'dashboard:ver' }],
  },
  {
    grupo: 'Operación',
    opciones: [
      { ruta: '/ventas', texto: 'Ventas', icono: 'i-pedido', permiso: 'ventas:crear' },
      { ruta: '/pedidos', texto: 'Pedidos', icono: 'i-pedido', permiso: 'pedidos:editar' },
      { ruta: '/ventas/historial', texto: 'Historial de ventas', icono: 'i-pedido', permiso: 'ventas:crear' },
    ],
  },
  {
    grupo: 'Inventario',
    opciones: [
      { ruta: '/inventario', texto: 'Inventario', icono: 'i-caja', permiso: 'productos:ver' },
      { ruta: '/productos', texto: 'Productos', icono: 'i-etiqueta', permiso: 'productos:ver' },
      { ruta: '/inventario/ingresos', texto: 'Ingresos', icono: 'i-intercambio', permiso: 'ingresos:ver' },
    ],
  },

  {
    grupo: 'Terceros',
    opciones: [
      { ruta: '/clientes', texto: 'Clientes', icono: 'i-usuario', permiso: 'clientes:editar' },
      { ruta: '/proveedores', texto: 'Proveedores', icono: 'i-intercambio', permiso: 'proveedores:ver' },
    ],
  },

  {
    grupo: 'Administración',
    opciones: [
      { ruta: '/gestion', texto: 'Gestión', icono: 'i-usuario', permiso: 'usuarios:gestionar' },
      { ruta: '/gestion/descuentos', texto: 'Descuentos', icono: 'i-porcentaje', permiso: 'descuentos:gestionar' },
    ],
  },
];

const iniciales = (nombre) =>
  nombre
    .split(/\s+/)
    .slice(0, 2)
    .map((palabra) => palabra[0]?.toUpperCase() ?? '')
    .join('');

const puede = (usuario, permiso) => Array.isArray(usuario?.permisos) && usuario.permisos.includes(permiso);

/** Las opciones del menú que este usuario puede ver, agrupadas. Los grupos vacíos no salen. */
export const opcionesDelMenu = (usuario) =>
  MENU.map(({ grupo, opciones }) => ({
    grupo,
    opciones: opciones.filter((opcion) => puede(usuario, opcion.permiso)),
  })).filter(({ opciones }) => opciones.length > 0);

const menuHtml = (usuario, rutaActual) =>
  opcionesDelMenu(usuario)
    .map(
      ({ grupo, opciones }) => `
        <li class="app-nav-grupo">
          <span class="app-nav-titulo">${esc(grupo)}</span>
          <ul>
            ${opciones
              .map(
                (opcion) => `
                  <li><a href="#${opcion.ruta}"${opcion.ruta === rutaActual ? ' aria-current="page"' : ''}>${icono(opcion.icono)}${esc(opcion.texto)}</a></li>`
              )
              .join('')}
          </ul>
        </li>`
    )
    .join('');

// Buscador de la barra superior: cada pantalla dice si lo quiere y con qué textos.
// Conserva el id "buscar" que ya usaban inventario.js y gestion.js.
const buscadorHtml = (buscador) =>
  buscador
    ? `
      <label class="buscador">
        ${icono('i-buscar')}
        <span class="sr-only">${esc(buscador.etiqueta)}</span>
        <input type="search" id="buscar" placeholder="${esc(buscador.placeholder)}" maxlength="${buscador.maxlength ?? 100}" autocomplete="off" />
      </label>`
    : '<span></span>';

/**
 * HTML del cascarón con el contenido de la pantalla dentro de <main>.
 * @param {object} opciones
 * @param {object} opciones.usuario el de GET /api/auth/me (nombre y permisos)
 * @param {string} opciones.rutaActual por ejemplo '/inventario', para marcar la opción activa
 * @param {object|null} opciones.buscador { etiqueta, placeholder, maxlength } o null si la pantalla no busca
 * @param {string} opciones.contenido HTML de la pantalla (va dentro de <main class="app-contenido">)
 */
export const cascaronHtml = ({ usuario, rutaActual, buscador = null, contenido }) => `
  <div class="app">
    <a class="saltar-contenido" href="#contenido-principal">Saltar al contenido</a>
    <aside class="app-lateral" id="menu-lateral" aria-label="Menú">
      <div class="app-lateral-cabecera">
        <a class="marca" href="#/dashboard">
          <svg class="marca-logo" aria-hidden="true" focusable="false"><use href="/iconos.svg#logo" /></svg>
          <span><span class="marca-nombre">FerroAdmin</span><span class="marca-lema">Gestión de inventario</span></span>
        </a>
        <button class="app-menu-cerrar" type="button" aria-label="Cerrar menú">${icono('i-cerrar')}</button>
      </div>
      <nav aria-label="Principal">
        <ul class="app-nav">${menuHtml(usuario, rutaActual)}</ul>
      </nav>
      <button class="app-salir" type="button" id="btn-salir">${icono('i-salir')}Cerrar sesión</button>
    </aside>
    <div class="app-menu-fondo" hidden></div>

    <div class="app-principal">
      <header class="app-superior">
        <button class="app-menu-boton" type="button" aria-controls="menu-lateral" aria-expanded="false" aria-label="Abrir menú">${icono('i-menu')}</button>
        <a class="app-marca-superior" href="#/dashboard" aria-label="FerroAdmin, ir al Dashboard">
          <svg class="marca-logo" aria-hidden="true" focusable="false"><use href="/iconos.svg#logo" /></svg>
        </a>
        ${buscadorHtml(buscador)}
        ${puede(usuario, 'dashboard:ver') ? '<div data-alertas></div>' : ''}
        <div class="app-usuario">
          <span class="avatar" aria-hidden="true">${esc(iniciales(usuario?.nombre ?? ''))}</span>
          <span class="app-usuario-nombre">${esc(usuario?.nombre ?? '')}</span>
        </div>
      </header>

      <main class="app-contenido" id="contenido-principal" tabindex="-1">${contenido}</main>
    </div>
  </div>
`;

/**
 * Activa lo común del cascarón ya pintado dentro de `raiz`: el botón de cerrar
 * sesión y el menú de la cuenta (cambiar contraseña, T25).
 */
export const activarCascaron = (raiz) => {
  raiz.querySelector('#btn-salir')?.addEventListener('click', cerrarSesion);
  raiz.querySelector('.saltar-contenido')?.addEventListener('click', (evento) => {
    evento.preventDefault();
    raiz.querySelector('#contenido-principal')?.focus();
  });
  activarMenuCuenta(raiz);
  activarCampana(raiz);
  activarMenuMovil(raiz);
};

// ---------- Menú móvil (T34) ----------

// Por debajo de este ancho el menú es un panel deslizante (igual que en app.css).
const ESCRITORIO = window.matchMedia('(min-width: 1024px)');

// Lo que puede recibir el foco dentro del panel, para atraparlo ahí.
const ENFOCABLES = 'a[href], button:not([disabled]), input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])';

// Si la pantalla anterior dejó el panel abierto (por ejemplo, al cambiar de
// ruta desde el menú), esta función deja la página como nueva.
let limpiarMenuAnterior = () => {};

function activarMenuMovil(raiz) {
  limpiarMenuAnterior();

  const panel = raiz.querySelector('#menu-lateral');
  const boton = raiz.querySelector('.app-menu-boton');
  const botonCerrar = raiz.querySelector('.app-menu-cerrar');
  const fondo = raiz.querySelector('.app-menu-fondo');
  if (!panel || !boton) return;

  const abierto = () => panel.classList.contains('abierto');

  const abrir = () => {
    panel.classList.add('abierto');
    fondo.hidden = false;
    boton.setAttribute('aria-expanded', 'true');
    document.documentElement.classList.add('menu-abierto'); // la página de atrás no se desplaza
    (panel.querySelector('[aria-current="page"]') ?? botonCerrar).focus();
  };

  const cerrar = (devolverFoco = true) => {
    if (!abierto()) return;
    panel.classList.remove('abierto');
    fondo.hidden = true;
    boton.setAttribute('aria-expanded', 'false');
    document.documentElement.classList.remove('menu-abierto');
    if (devolverFoco) boton.focus();
  };

  boton.addEventListener('click', abrir);
  botonCerrar.addEventListener('click', () => cerrar());
  fondo.addEventListener('click', () => cerrar());

  // Elegir una opción cierra el panel (aunque sea la pantalla en la que ya está).
  panel.querySelectorAll('nav a, .marca').forEach((enlace) => enlace.addEventListener('click', () => cerrar(false)));

  panel.addEventListener('keydown', (evento) => {
    if (!abierto()) return;
    if (evento.key === 'Escape') {
      cerrar();
      return;
    }
    if (evento.key !== 'Tab') return;

    // Foco atrapado: del último elemento vuelve al primero y al revés.
    const enfocables = [...panel.querySelectorAll(ENFOCABLES)].filter((el) => el.offsetParent !== null);
    const primero = enfocables[0];
    const ultimo = enfocables[enfocables.length - 1];
    if (evento.shiftKey && document.activeElement === primero) {
      evento.preventDefault();
      ultimo.focus();
    } else if (!evento.shiftKey && document.activeElement === ultimo) {
      evento.preventDefault();
      primero.focus();
    }
  });

  // Si la ventana crece hasta escritorio con el panel abierto, se cierra.
  const alCambiarAncho = (evento) => {
    if (evento.matches) cerrar(false);
  };
  ESCRITORIO.addEventListener('change', alCambiarAncho);

  // Al salir de esta pantalla (otra ruta, cerrar sesión), el panel no queda abierto.
  const alCambiarRuta = () => cerrar(false);
  window.addEventListener('hashchange', alCambiarRuta);

  limpiarMenuAnterior = () => {
    document.documentElement.classList.remove('menu-abierto');
    ESCRITORIO.removeEventListener('change', alCambiarAncho);
    window.removeEventListener('hashchange', alCambiarRuta);
  };
}
