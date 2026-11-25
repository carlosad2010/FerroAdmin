import { api, ErrorApi } from './api.js';
import { cascaronHtml, activarCascaron } from './componentes/cascaron.js'; // T33
import { esc, icono, fechaCorta } from './componentes/formato.js';
import { abrirModal } from './componentes/modal.js';
import { tablaHtml, paginacionHtml, activarPaginacion } from './componentes/tabla.js';

const USUARIOS_POR_PAGINA = 20;
const ESPERA_BUSQUEDA_MS = 300;

let raiz;
let estado;
const $ = (selector) => raiz.querySelector(selector);

const mensajeDe = (error) =>
  error instanceof ErrorApi ? error.message : 'Ocurrió un error inesperado.';

// T33: el menú y la barra superior salen del cascarón común (componentes/cascaron.js).
const plantilla = (usuario) =>
  cascaronHtml({
    usuario,
    rutaActual: '/gestion',
    buscador: { etiqueta: 'Buscar usuario', placeholder: 'Buscar por nombre o correo', maxlength: 150 },
    contenido: `
  <div class="cabecera-pagina">
    <h1>Gestión</h1>
    <p>Usuarios, roles y solicitudes de administrador</p>
  </div>
  <nav class="pestanas-gestion" aria-label="Secciones de Gestión">
    <a class="btn btn-primario" href="#/gestion" aria-current="page">Usuarios</a>
    ${usuario.permisos?.includes('descuentos:gestionar') ? '<a class="btn btn-secundario" href="#/gestion/descuentos">Descuentos</a>' : ''}
  </nav>

  <section class="tarjeta seccion" aria-labelledby="t-gestion">
    <div class="seccion-cabecera">
      <h2 id="t-gestion">Usuarios</h2>
    </div>

    <div class="herramientas herramientas-gestion">
      <div class="campo">
        <label for="filtro-rol">Rol</label>
        <select id="filtro-rol">
          <option value="">Todos los roles</option>
          <option value="administrador">Administrador</option>
          <option value="empleado">Empleado</option>
        </select>
      </div>
      <div class="campo">
        <label for="filtro-activo">Estado</label>
        <select id="filtro-activo">
          <option value="">Todos los estados</option>
          <option value="true">Activos</option>
          <option value="false">Inactivos</option>
        </select>
      </div>
      <div class="campo">
        <label for="filtro-solicitud">Solicitudes</label>
        <select id="filtro-solicitud">
          <option value="">Todas</option>
          <option value="pendiente">Administrador pendiente</option>
        </select>
      </div>
    </div>

    <div id="aviso" aria-live="polite"></div>
    <div id="listado"></div>
    <div id="paginacion"></div>
  </section>
`,
  });

const insigniaRol = (rol) =>
  `<span class="insignia ${rol === 'administrador' ? 'insignia-bajo' : 'insignia-ok'}">${esc(rol === 'administrador' ? 'Administrador' : 'Empleado')}</span>`;

const insigniaEstado = (activo) =>
  `<span class="insignia ${activo ? 'insignia-ok' : 'insignia-agotado'}">${activo ? 'Activo' : 'Inactivo'}</span>`;

const insigniaSolicitud = (solicitud) => {
  if (solicitud === 'pendiente') return '<span class="insignia insignia-bajo">Pendiente</span>';
  if (solicitud === 'aprobada') return '<span class="insignia insignia-ok">Aprobada</span>';
  if (solicitud === 'rechazada') return '<span class="insignia insignia-agotado">Rechazada</span>';
  return '<span class="texto-suave">—</span>';
};

const COLUMNAS = [
  { titulo: 'Usuario', celda: (usuario) => `<strong>${esc(usuario.nombre)}</strong><br><span class="texto-suave">${esc(usuario.email)}</span>` },
  { titulo: 'Rol', celda: (usuario) => insigniaRol(usuario.rol) },
  { titulo: 'Estado', celda: (usuario) => insigniaEstado(usuario.activo) },
  { titulo: 'Solicitud', celda: (usuario) => insigniaSolicitud(usuario.solicitudAdmin) },
  { titulo: 'Creado', celda: (usuario) => esc(fechaCorta(usuario.creadoEn)) },
  {
    titulo: 'Acciones',
    sinTitulo: true,
    clase: 'acciones',
    celda: (usuario) => {
      const solicitud = usuario.solicitudAdmin === 'pendiente'
        ? `
          <button class="btn btn-pequeno btn-primario" type="button" data-accion="aprobar" data-id="${usuario.id}">Aprobar</button>
          <button class="btn btn-pequeno btn-secundario" type="button" data-accion="rechazar" data-id="${usuario.id}">Rechazar</button>`
        : '';
      return `
        ${solicitud}
        <button class="btn btn-pequeno btn-secundario" type="button" data-accion="rol" data-id="${usuario.id}">
          ${usuario.rol === 'administrador' ? 'Hacer empleado' : 'Hacer administrador'}
        </button>
        <button class="btn btn-pequeno ${usuario.activo ? 'btn-peligro' : 'btn-primario'}" type="button" data-accion="estado" data-id="${usuario.id}">
          ${usuario.activo ? 'Inactivar' : 'Activar'}
        </button>`;
    },
  },
];

function avisar(texto, tipo = 'exito') {
  const aviso = $('#aviso');
  if (!texto) {
    aviso.innerHTML = '';
    return;
  }
  aviso.innerHTML = `<p class="mensaje mensaje-${tipo}" role="${tipo === 'error' ? 'alert' : 'status'}">${esc(texto)}</p>`;
}

function pintarListado() {
  $('#listado').innerHTML = tablaHtml({
    titulo: 'Usuarios',
    columnas: COLUMNAS,
    filas: estado.usuarios,
    vacio: 'Ningún usuario coincide con los filtros.',
  });
  $('#paginacion').innerHTML = paginacionHtml(estado.meta, 'usuarios');
}

async function cargarUsuarios() {
  const vista = estado;
  const turno = ++vista.peticion;
  const parametros = new URLSearchParams({
    pagina: String(vista.pagina),
    limite: String(USUARIOS_POR_PAGINA),
  });
  if (vista.buscar) parametros.set('buscar', vista.buscar);
  if (vista.rol) parametros.set('rol', vista.rol);
  if (vista.activo) parametros.set('activo', vista.activo);
  if (vista.solicitud) parametros.set('solicitud', vista.solicitud);

  try {
    const respuesta = await api(`/usuarios?${parametros}`);
    if (vista !== estado || turno !== vista.peticion) return;
    if (respuesta.data.length === 0 && respuesta.meta.total > 0 && vista.pagina > 1) {
      vista.pagina = Math.max(respuesta.meta.totalPaginas, 1);
      await cargarUsuarios();
      return;
    }
    vista.usuarios = respuesta.data;
    vista.meta = respuesta.meta;
    pintarListado();
  } catch (error) {
    if (vista !== estado || turno !== vista.peticion) return;
    if (error.codigo !== 'NO_AUTENTICADO') avisar(mensajeDe(error), 'error');
  }
}

function abrirConfirmacion(usuario, tipo) {
  const esSolicitud = tipo === 'aprobar' || tipo === 'rechazar';
  const esRol = tipo === 'rol';
  const esEstado = tipo === 'estado';

  let titulo;
  let textoAccion;
  if (esSolicitud) {
    titulo = `${tipo === 'aprobar' ? 'Aprobar' : 'Rechazar'} solicitud de ${esc(usuario.nombre)}`;
    textoAccion = tipo === 'aprobar' ? 'Aprobar solicitud' : 'Rechazar solicitud';
  } else if (esRol) {
    titulo = `Cambiar rol de ${esc(usuario.nombre)}`;
    textoAccion = 'Guardar cambio';
  } else {
    titulo = `${usuario.activo ? 'Inactivar' : 'Activar'} a ${esc(usuario.nombre)}`;
    textoAccion = usuario.activo ? 'Inactivar cuenta' : 'Activar cuenta';
  }

  abrirModal({
    contenedor: raiz,
    titulo,
    textoAccion,
    claseAccion: esEstado && usuario.activo ? 'btn-peligro' : 'btn-primario',
    cuerpo: esRol
      ? `
        <div class="campo">
          <label for="nuevo-rol">Nuevo rol</label>
          <select id="nuevo-rol" name="nuevoRol">
            <option value="administrador"${usuario.rol === 'administrador' ? ' selected' : ''}>Administrador</option>
            <option value="empleado"${usuario.rol === 'empleado' ? ' selected' : ''}>Empleado</option>
          </select>
          <p class="error" id="error-nuevo-rol" aria-live="polite"></p>
        </div>`
      : `<p>Esta acción quedará registrada en la actividad del sistema.</p>`,
    alConfirmar: async (form) => {
      if (esSolicitud) {
        await api(`/usuarios/${usuario.id}/solicitud`, {
          metodo: 'PATCH',
          cuerpo: { accion: tipo },
        });
        return `Solicitud ${tipo === 'aprobar' ? 'aprobada' : 'rechazada'} correctamente.`;
      }
      if (esRol) {
        const nuevoRol = form.querySelector('#nuevo-rol').value;
        await api(`/usuarios/${usuario.id}/rol`, {
          metodo: 'PATCH',
          cuerpo: { rol: nuevoRol },
        });
        return `Rol cambiado a ${nuevoRol}.`;
      }
      await api(`/usuarios/${usuario.id}/estado`, {
        metodo: 'PATCH',
        cuerpo: { activo: !usuario.activo },
      });
      return `Cuenta ${usuario.activo ? 'inactivada' : 'activada'} correctamente.`;
    },
    alExito: async (texto) => {
      avisar(texto);
      await cargarUsuarios();
    },
  });
}

export function mostrarGestion(contenedor, usuario) {
  raiz = contenedor;
  estado = {
    buscar: '',
    rol: '',
    activo: '',
    solicitud: '',
    pagina: 1,
    peticion: 0,
    usuarios: [],
    meta: { total: 0, pagina: 1, limite: USUARIOS_POR_PAGINA, totalPaginas: 0 },
  };

  raiz.innerHTML = plantilla(usuario);
  activarCascaron(raiz); // T33: cerrar sesión y menú de la cuenta

  let temporizador;
  $('#buscar').addEventListener('input', (evento) => {
    clearTimeout(temporizador);
    const vista = estado;
    temporizador = setTimeout(() => {
      if (vista !== estado) return;
      vista.buscar = evento.target.value.trim();
      vista.pagina = 1;
      cargarUsuarios();
    }, ESPERA_BUSQUEDA_MS);
  });

  for (const [id, campo] of [
    ['filtro-rol', 'rol'],
    ['filtro-activo', 'activo'],
    ['filtro-solicitud', 'solicitud'],
  ]) {
    $(`#${id}`).addEventListener('change', (evento) => {
      estado[campo] = evento.target.value;
      estado.pagina = 1;
      cargarUsuarios();
    });
  }

  activarPaginacion($('#paginacion'), (numero) => {
    estado.pagina = numero;
    cargarUsuarios();
  });

  $('#listado').addEventListener('click', (evento) => {
    const boton = evento.target.closest('button[data-accion]');
    if (!boton) return;
    const usuarioSeleccionado = estado.usuarios.find((item) => item.id === Number(boton.dataset.id));
    if (!usuarioSeleccionado) return;
    abrirConfirmacion(usuarioSeleccionado, boton.dataset.accion);
  });

  pintarListado();
  cargarUsuarios();
}
