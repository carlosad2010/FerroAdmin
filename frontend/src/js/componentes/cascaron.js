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
// El menú móvil deslizante (botón ☰, foco atrapado, Esc) es la T34.

// Grupos del menú en el orden del §1.2. Cada pantalla nueva se agrega aquí
// cuando exista (ventas, pedidos, clientes, proveedores, ingresos, descuentos…).
const MENU = [
  {
    grupo: 'General',
    opciones: [{ ruta: '/dashboard', texto: 'Dashboard', icono: 'i-panel', permiso: 'dashboard:ver' }],
  },
  {
    grupo: 'Inventario',
    opciones: [
      { ruta: '/inventario', texto: 'Inventario', icono: 'i-caja', permiso: 'productos:ver' },
      { ruta: '/productos', texto: 'Productos', icono: 'i-etiqueta', permiso: 'productos:ver' },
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
    opciones: [{ ruta: '/gestion', texto: 'Gestión', icono: 'i-usuario', permiso: 'usuarios:gestionar' }],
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
    <aside class="app-lateral">
      <a class="marca" href="#/dashboard">
        <svg class="marca-logo" aria-hidden="true" focusable="false"><use href="/iconos.svg#logo" /></svg>
        <span><span class="marca-nombre">FerroAdmin</span><span class="marca-lema">Gestión de inventario</span></span>
      </a>
      <nav aria-label="Principal">
        <ul class="app-nav">${menuHtml(usuario, rutaActual)}</ul>
      </nav>
      <button class="app-salir" type="button" id="btn-salir">${icono('i-salir')}Cerrar sesión</button>
    </aside>

    <div class="app-principal">
      <header class="app-superior">
        ${buscadorHtml(buscador)}
        ${puede(usuario, 'dashboard:ver') ? '<div data-alertas></div>' : ''}
        <div class="app-usuario">
          <span class="avatar" aria-hidden="true">${esc(iniciales(usuario?.nombre ?? ''))}</span>
          <span class="app-usuario-nombre">${esc(usuario?.nombre ?? '')}</span>
        </div>
      </header>

      <main class="app-contenido">${contenido}</main>
    </div>
  </div>
`;

/**
 * Activa lo común del cascarón ya pintado dentro de `raiz`: el botón de cerrar
 * sesión y el menú de la cuenta (cambiar contraseña, T25).
 */
export const activarCascaron = (raiz) => {
  raiz.querySelector('#btn-salir')?.addEventListener('click', cerrarSesion);
  activarMenuCuenta(raiz);
  activarCampana(raiz);
};
