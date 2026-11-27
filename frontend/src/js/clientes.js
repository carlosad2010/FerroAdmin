import { api, ErrorApi } from './api.js';
import { cascaronHtml, activarCascaron } from './componentes/cascaron.js';
import { esc, icono } from './componentes/formato.js';
import { abrirModal } from './componentes/modal.js';
import { activarFormularioPersona, camposPersonaHtml, leerPersona } from './componentes/formularioPersona.js';
import { tablaHtml, paginacionHtml, activarPaginacion } from './componentes/tabla.js';

// Pantalla de clientes (T43, CONTRATO_API.md §5.9). Usa los componentes de la T35
// (tabla, paginación, modal y formulario de persona) y la API de la T38.
// Copia el molde de descuentos.js: listado con filtros + modal para crear y editar.

const CLIENTES_POR_PAGINA = 20;
const ESPERA_BUSQUEDA_MS = 300;

let raiz;
let estado;
const $ = (selector) => raiz.querySelector(selector);

const mensajeDe = (error) =>
  error instanceof ErrorApi ? error.message : 'Ocurrió un error inesperado.';

const esPantallaActual = () => location.hash.split('?')[0] === '#/clientes';

const plantilla = (usuario) =>
  cascaronHtml({
    usuario,
    rutaActual: '/clientes',
    buscador: {
      etiqueta: 'Buscar cliente por nombre o documento',
      placeholder: 'Buscar por nombre o documento',
      maxlength: 100,
    },
    contenido: `
      <div class="cabecera-pagina">
        <h1>Clientes</h1>
        <p>Personas naturales y empresas a quienes les vendes</p>
      </div>

      <section class="tarjeta seccion" aria-labelledby="t-clientes">
        <div class="seccion-cabecera">
          <h2 id="t-clientes">Listado de clientes</h2>
          <button class="btn btn-acento" type="button" id="btn-nuevo">${icono('i-mas', 'icono-sm')}Nuevo cliente</button>
        </div>

        <div class="herramientas herramientas-clientes">
          <div class="campo">
            <label for="filtro-tipo">Tipo de persona</label>
            <select id="filtro-tipo">
              <option value="">Todos los tipos</option>
              <option value="natural">Personas naturales</option>
              <option value="empresa">Empresas</option>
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
        </div>

        <div id="aviso" aria-live="polite"></div>
        <div id="listado"></div>
        <div id="paginacion"></div>
      </section>
    `,
  });

const estadoHtml = (activo) =>
  `<span class="insignia ${activo ? 'insignia-ok' : 'insignia-agotado'}">${activo ? 'Activo' : 'Inactivo'}</span>`;

// "CC 1020304050" o, con NIT, "NIT 900123456-8"
const documentoTexto = (cliente) =>
  `${esc(cliente.tipoDocumento)} ${esc(cliente.numeroDocumento)}${cliente.digitoVerificacion ? `-${esc(cliente.digitoVerificacion)}` : ''}`;

const contactoTexto = (cliente) => {
  const partes = [cliente.telefono, cliente.correo].filter(Boolean).map(esc);
  return partes.length ? partes.join('<br>') : '<span class="texto-suave">Sin datos</span>';
};

// Quien no tiene `clientes:inactivar` (el empleado) no ve el botón de inactivar o activar.
const columnas = () => [
  {
    titulo: 'Cliente',
    celda: (cliente) =>
      `<strong>${esc(cliente.nombre)}</strong><br><span class="texto-suave">${documentoTexto(cliente)}</span>`,
  },
  { titulo: 'Tipo', celda: (cliente) => (cliente.tipoPersona === 'empresa' ? 'Empresa' : 'Persona natural') },
  { titulo: 'Contacto', celda: contactoTexto },
  { titulo: 'Ciudad', celda: (cliente) => (cliente.ciudad ? esc(cliente.ciudad) : '—') },
  { titulo: 'Estado', celda: (cliente) => estadoHtml(cliente.activo) },
  {
    titulo: 'Acciones',
    sinTitulo: true,
    clase: 'acciones',
    celda: (cliente) => `
      <button class="btn btn-pequeno btn-secundario" type="button" data-accion="editar" data-id="${cliente.id}">Editar</button>
      ${
        estado.puedeInactivar
          ? `<button class="btn btn-pequeno ${cliente.activo ? 'btn-peligro' : 'btn-primario'}" type="button" data-accion="estado" data-id="${cliente.id}">${cliente.activo ? 'Inactivar' : 'Activar'}</button>`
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
    titulo: 'Clientes',
    columnas: columnas(),
    filas: estado.clientes,
    vacio: 'No hay clientes que coincidan con la búsqueda.',
  });
  $('#paginacion').innerHTML = paginacionHtml(estado.meta, 'clientes');
}

async function cargarClientes() {
  if (!esPantallaActual()) return;
  const vista = estado;
  const turno = ++vista.peticion; // si llega una respuesta vieja, se descarta
  const parametros = new URLSearchParams({
    pagina: String(vista.pagina),
    limite: String(CLIENTES_POR_PAGINA),
  });
  if (vista.buscar) parametros.set('buscar', vista.buscar);
  if (vista.tipoPersona) parametros.set('tipoPersona', vista.tipoPersona);
  if (vista.activo) parametros.set('activo', vista.activo);

  try {
    const respuesta = await api(`/clientes?${parametros}`);
    if (vista !== estado || !esPantallaActual() || turno !== vista.peticion) return;
    // Si se vació la última página (por ejemplo, tras inactivar con un filtro), se vuelve a la anterior.
    if (respuesta.data.length === 0 && respuesta.meta.total > 0 && vista.pagina > 1) {
      vista.pagina = Math.max(respuesta.meta.totalPaginas, 1);
      await cargarClientes();
      return;
    }
    vista.clientes = respuesta.data;
    vista.meta = respuesta.meta;
    pintarListado();
  } catch (error) {
    if (vista !== estado || !esPantallaActual() || turno !== vista.peticion) return;
    if (error.codigo !== 'NO_AUTENTICADO') avisar(mensajeDe(error), 'error');
  }
}

// Crear (sin argumento) o editar (con el cliente que viene de la API).
function abrirFormulario(cliente = null) {
  abrirModal({
    contenedor: raiz,
    titulo: cliente ? `Editar ${esc(cliente.nombre)}` : 'Nuevo cliente',
    textoAccion: cliente ? 'Guardar cambios' : 'Crear cliente',
    campoConflicto: 'numeroDocumento', // un 409 (documento repetido) se muestra bajo ese campo
    cuerpo: camposPersonaHtml(cliente ?? {}),
    alAbrir: activarFormularioPersona,
    alConfirmar: async (form) => {
      const datos = leerPersona(form); // el correo es opcional en clientes
      if (!datos) return '';
      await api(cliente ? `/clientes/${cliente.id}` : '/clientes', {
        metodo: cliente ? 'PUT' : 'POST',
        cuerpo: datos,
      });
      return cliente ? 'Cliente actualizado correctamente.' : 'Cliente creado correctamente.';
    },
    alExito: async (texto) => {
      avisar(texto);
      await cargarClientes();
    },
  });
}

function abrirConfirmacionEstado(cliente) {
  const nuevoEstado = !cliente.activo;
  abrirModal({
    contenedor: raiz,
    titulo: `${nuevoEstado ? 'Activar' : 'Inactivar'} a ${esc(cliente.nombre)}`,
    textoAccion: nuevoEstado ? 'Activar cliente' : 'Inactivar cliente',
    claseAccion: nuevoEstado ? 'btn-primario' : 'btn-peligro',
    cuerpo: '<p>El cliente no se elimina: queda en el historial y puedes volver a cambiar su estado después.</p>',
    alConfirmar: async () => {
      await api(`/clientes/${cliente.id}/estado`, { metodo: 'PATCH', cuerpo: { activo: nuevoEstado } });
      return `Cliente ${nuevoEstado ? 'activado' : 'inactivado'} correctamente.`;
    },
    alExito: async (texto) => {
      avisar(texto);
      await cargarClientes();
    },
  });
}

export function mostrarClientes(contenedor, usuario) {
  raiz = contenedor;
  estado = {
    buscar: '',
    tipoPersona: '',
    activo: '',
    pagina: 1,
    peticion: 0,
    clientes: [],
    puedeInactivar: usuario.permisos?.includes('clientes:inactivar') ?? false,
    meta: { total: 0, pagina: 1, limite: CLIENTES_POR_PAGINA, totalPaginas: 0 },
  };
  raiz.innerHTML = plantilla(usuario);
  activarCascaron(raiz);

  $('#btn-nuevo').addEventListener('click', () => abrirFormulario());

  // Búsqueda con espera: no se consulta en cada tecla.
  let temporizador;
  $('#buscar').addEventListener('input', (evento) => {
    clearTimeout(temporizador);
    const vista = estado;
    temporizador = setTimeout(() => {
      if (vista !== estado || !esPantallaActual()) return;
      vista.buscar = evento.target.value.trim();
      vista.pagina = 1;
      cargarClientes();
    }, ESPERA_BUSQUEDA_MS);
  });

  $('#filtro-tipo').addEventListener('change', (evento) => {
    estado.tipoPersona = evento.target.value;
    estado.pagina = 1;
    cargarClientes();
  });
  $('#filtro-activo').addEventListener('change', (evento) => {
    estado.activo = evento.target.value;
    estado.pagina = 1;
    cargarClientes();
  });

  activarPaginacion($('#paginacion'), (numero) => {
    estado.pagina = numero;
    cargarClientes();
  });

  $('#listado').addEventListener('click', (evento) => {
    const boton = evento.target.closest('button[data-accion]');
    if (!boton) return;
    const cliente = estado.clientes.find((item) => item.id === Number(boton.dataset.id));
    if (!cliente) return;
    if (boton.dataset.accion === 'editar') abrirFormulario(cliente);
    else abrirConfirmacionEstado(cliente);
  });

  pintarListado();
  cargarClientes();
}