import { api, ErrorApi } from './api.js';
import { cascaronHtml, activarCascaron } from './componentes/cascaron.js';
import { esc, icono } from './componentes/formato.js';
import { abrirModal } from './componentes/modal.js';
import { activarFormularioPersona, camposPersonaHtml, leerPersona } from './componentes/formularioPersona.js';
import { tablaHtml, paginacionHtml, activarPaginacion } from './componentes/tabla.js';

// Pantalla de proveedores (T42, CONTRATO_API.md §5.10). Usa los componentes de la T35
// (tabla, paginación, modal y formulario de persona) y la API de la T37.
// Copia el molde de clientes.js, con tres diferencias que fija el contrato:
//   - el correo es obligatorio (a él se envía el pedido);
//   - todos ven la lista (proveedores:ver), pero solo el administrador crea, edita e inactiva
//     (proveedores:editar): el empleado ve la pantalla sin botones;
//   - se muestra la persona de contacto de las empresas.

const PROVEEDORES_POR_PAGINA = 20;
const ESPERA_BUSQUEDA_MS = 300;

let raiz;
let estado;
const $ = (selector) => raiz.querySelector(selector);

const mensajeDe = (error) =>
  error instanceof ErrorApi ? error.message : 'Ocurrió un error inesperado.';

const esPantallaActual = () => location.hash.split('?')[0] === '#/proveedores';

const plantilla = (usuario, puedeEditar) =>
  cascaronHtml({
    usuario,
    rutaActual: '/proveedores',
    buscador: {
      etiqueta: 'Buscar proveedor por nombre o documento',
      placeholder: 'Buscar por nombre o documento',
      maxlength: 100,
    },
    contenido: `
      <div class="cabecera-pagina">
        <h1>Proveedores</h1>
        <p>Personas naturales y empresas a quienes les compras</p>
      </div>

      <section class="tarjeta seccion" aria-labelledby="t-proveedores">
        <div class="seccion-cabecera">
          <h2 id="t-proveedores">Listado de proveedores</h2>
          ${
            puedeEditar
              ? `<button class="btn btn-acento" type="button" id="btn-nuevo">${icono('i-mas', 'icono-sm')}Nuevo proveedor</button>`
              : ''
          }
        </div>

        <div class="herramientas herramientas-proveedores">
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
const documentoTexto = (proveedor) =>
  `${esc(proveedor.tipoDocumento)} ${esc(proveedor.numeroDocumento)}${proveedor.digitoVerificacion ? `-${esc(proveedor.digitoVerificacion)}` : ''}`;

// Teléfono y correo (el correo siempre existe en un proveedor).
const contactoTexto = (proveedor) => {
  const partes = [proveedor.telefono, proveedor.correo].filter(Boolean).map(esc);
  return partes.length ? partes.join('<br>') : '<span class="texto-suave">Sin datos</span>';
};

// Debajo del nombre: el documento y, en una empresa, la persona de contacto.
// Todo va dentro de un <div>: en la vista de tarjetas del celular, cada elemento suelto de la celda
// quedaría como una columna aparte.
const proveedorTexto = (proveedor) =>
  `<div><strong>${esc(proveedor.nombre)}</strong><br><span class="texto-suave">${documentoTexto(proveedor)}</span>${
    proveedor.contacto ? `<br><span class="texto-suave">Contacto: ${esc(proveedor.contacto)}</span>` : ''
  }</div>`;

// Quien no tiene `proveedores:editar` (el empleado) no ve la columna de acciones.
const columnas = () => [
  { titulo: 'Proveedor', celda: proveedorTexto },
  { titulo: 'Tipo', celda: (proveedor) => (proveedor.tipoPersona === 'empresa' ? 'Empresa' : 'Persona natural') },
  { titulo: 'Contacto', celda: contactoTexto },
  { titulo: 'Ciudad', celda: (proveedor) => (proveedor.ciudad ? esc(proveedor.ciudad) : '—') },
  { titulo: 'Estado', celda: (proveedor) => estadoHtml(proveedor.activo) },
  ...(estado.puedeEditar
    ? [
        {
          titulo: 'Acciones',
          sinTitulo: true,
          clase: 'acciones',
          celda: (proveedor) => `
            <button class="btn btn-pequeno btn-secundario" type="button" data-accion="editar" data-id="${proveedor.id}">Editar</button>
            <button class="btn btn-pequeno ${proveedor.activo ? 'btn-peligro' : 'btn-primario'}" type="button" data-accion="estado" data-id="${proveedor.id}">${proveedor.activo ? 'Inactivar' : 'Activar'}</button>`,
        },
      ]
    : []),
];

function avisar(texto, tipo = 'exito') {
  const contenedor = $('#aviso');
  contenedor.innerHTML = texto
    ? `<p class="mensaje mensaje-${tipo}" role="${tipo === 'error' ? 'alert' : 'status'}">${esc(texto)}</p>`
    : '';
}

function pintarListado() {
  $('#listado').innerHTML = tablaHtml({
    titulo: 'Proveedores',
    columnas: columnas(),
    filas: estado.proveedores,
    vacio: 'No hay proveedores que coincidan con la búsqueda.',
  });
  $('#paginacion').innerHTML = paginacionHtml(estado.meta, 'proveedores');
}

async function cargarProveedores() {
  if (!esPantallaActual()) return;
  const vista = estado;
  const turno = ++vista.peticion; // si llega una respuesta vieja, se descarta
  const parametros = new URLSearchParams({
    pagina: String(vista.pagina),
    limite: String(PROVEEDORES_POR_PAGINA),
  });
  if (vista.buscar) parametros.set('buscar', vista.buscar);
  if (vista.tipoPersona) parametros.set('tipoPersona', vista.tipoPersona);
  if (vista.activo) parametros.set('activo', vista.activo);

  try {
    const respuesta = await api(`/proveedores?${parametros}`);
    if (vista !== estado || !esPantallaActual() || turno !== vista.peticion) return;
    // Si se vació la última página (por ejemplo, tras inactivar con un filtro), se vuelve a la anterior.
    if (respuesta.data.length === 0 && respuesta.meta.total > 0 && vista.pagina > 1) {
      vista.pagina = Math.max(respuesta.meta.totalPaginas, 1);
      await cargarProveedores();
      return;
    }
    vista.proveedores = respuesta.data;
    vista.meta = respuesta.meta;
    pintarListado();
  } catch (error) {
    if (vista !== estado || !esPantallaActual() || turno !== vista.peticion) return;
    if (error.codigo !== 'NO_AUTENTICADO') avisar(mensajeDe(error), 'error');
  }
}

// Crear (sin argumento) o editar (con el proveedor que viene de la API).
function abrirFormulario(proveedor = null) {
  abrirModal({
    contenedor: raiz,
    titulo: proveedor ? `Editar ${esc(proveedor.nombre)}` : 'Nuevo proveedor',
    textoAccion: proveedor ? 'Guardar cambios' : 'Crear proveedor',
    campoConflicto: 'numeroDocumento', // un 409 (documento repetido) se muestra bajo ese campo
    cuerpo: camposPersonaHtml(proveedor ?? {}),
    alAbrir: activarFormularioPersona,
    alConfirmar: async (form) => {
      const datos = leerPersona(form, { correoObligatorio: true }); // en proveedores el correo es obligatorio
      if (!datos) return '';
      await api(proveedor ? `/proveedores/${proveedor.id}` : '/proveedores', {
        metodo: proveedor ? 'PUT' : 'POST',
        cuerpo: datos,
      });
      return proveedor ? 'Proveedor actualizado correctamente.' : 'Proveedor creado correctamente.';
    },
    alExito: async (texto) => {
      avisar(texto);
      await cargarProveedores();
    },
  });
}

function abrirConfirmacionEstado(proveedor) {
  const nuevoEstado = !proveedor.activo;
  abrirModal({
    contenedor: raiz,
    titulo: `${nuevoEstado ? 'Activar' : 'Inactivar'} a ${esc(proveedor.nombre)}`,
    textoAccion: nuevoEstado ? 'Activar proveedor' : 'Inactivar proveedor',
    claseAccion: nuevoEstado ? 'btn-primario' : 'btn-peligro',
    cuerpo: nuevoEstado
      ? '<p>El proveedor volverá a estar disponible para los pedidos nuevos.</p>'
      : '<p>El proveedor no se elimina: queda en el historial de pedidos y puedes volver a activarlo después. Mientras esté inactivo no podrás usarlo en pedidos nuevos.</p>',
    alConfirmar: async () => {
      await api(`/proveedores/${proveedor.id}/estado`, { metodo: 'PATCH', cuerpo: { activo: nuevoEstado } });
      return `Proveedor ${nuevoEstado ? 'activado' : 'inactivado'} correctamente.`;
    },
    alExito: async (texto) => {
      avisar(texto);
      await cargarProveedores();
    },
  });
}

export function mostrarProveedores(contenedor, usuario) {
  raiz = contenedor;
  estado = {
    buscar: '',
    tipoPersona: '',
    activo: '',
    pagina: 1,
    peticion: 0,
    proveedores: [],
    puedeEditar: usuario.permisos?.includes('proveedores:editar') ?? false,
    meta: { total: 0, pagina: 1, limite: PROVEEDORES_POR_PAGINA, totalPaginas: 0 },
  };
  raiz.innerHTML = plantilla(usuario, estado.puedeEditar);
  activarCascaron(raiz);

  $('#btn-nuevo')?.addEventListener('click', () => abrirFormulario());

  // Búsqueda con espera: no se consulta en cada tecla.
  let temporizador;
  $('#buscar').addEventListener('input', (evento) => {
    clearTimeout(temporizador);
    const vista = estado;
    temporizador = setTimeout(() => {
      if (vista !== estado || !esPantallaActual()) return;
      vista.buscar = evento.target.value.trim();
      vista.pagina = 1;
      cargarProveedores();
    }, ESPERA_BUSQUEDA_MS);
  });

  $('#filtro-tipo').addEventListener('change', (evento) => {
    estado.tipoPersona = evento.target.value;
    estado.pagina = 1;
    cargarProveedores();
  });
  $('#filtro-activo').addEventListener('change', (evento) => {
    estado.activo = evento.target.value;
    estado.pagina = 1;
    cargarProveedores();
  });

  activarPaginacion($('#paginacion'), (numero) => {
    estado.pagina = numero;
    cargarProveedores();
  });

  $('#listado').addEventListener('click', (evento) => {
    const boton = evento.target.closest('button[data-accion]');
    if (!boton) return;
    const proveedor = estado.proveedores.find((item) => item.id === Number(boton.dataset.id));
    if (!proveedor) return;
    if (boton.dataset.accion === 'editar') abrirFormulario(proveedor);
    else abrirConfirmacionEstado(proveedor);
  });

  pintarListado();
  cargarProveedores();
}