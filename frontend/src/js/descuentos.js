import { api, ErrorApi } from './api.js';
import { cascaronHtml, activarCascaron } from './componentes/cascaron.js';
import { esc, icono } from './componentes/formato.js';
import { abrirModal, marcar } from './componentes/modal.js';
import { tablaHtml, paginacionHtml, activarPaginacion } from './componentes/tabla.js';

const DESCUENTOS_POR_PAGINA = 20;
const ESPERA_BUSQUEDA_MS = 300;
const FORMATO_FECHA = new Intl.DateTimeFormat('es-CO', {
  dateStyle: 'medium',
  timeZone: 'America/Bogota',
});

let raiz;
let estado;
const $ = (selector) => raiz.querySelector(selector);

const mensajeDe = (error) =>
  error instanceof ErrorApi ? error.message : 'Ocurrió un error inesperado.';

const esPantallaActual = () => location.hash.split('?')[0] === '#/gestion/descuentos';

const plantilla = (usuario) =>
  cascaronHtml({
    usuario,
    rutaActual: '/gestion/descuentos', // T34: Descuentos tiene su propia opción en el menú
    buscador: {
      etiqueta: 'Buscar descuento',
      placeholder: 'Buscar descuento',
      maxlength: 100,
    },
    contenido: `
      <div class="cabecera-pagina">
        <h1>Gestión</h1>
        <p>Descuentos y tope máximo</p>
      </div>

      <nav class="pestanas-gestion" aria-label="Secciones de Gestión">
        ${usuario.permisos?.includes('usuarios:gestionar') ? '<a class="btn btn-secundario" href="#/gestion">Usuarios</a>' : ''}
        <a class="btn btn-primario" href="#/gestion/descuentos" aria-current="page">Descuentos</a>
      </nav>

      <section class="tarjeta seccion" aria-labelledby="t-tope">
        <div class="seccion-cabecera">
          <div>
            <h2 id="t-tope">Tope máximo</h2>
            <p class="texto-suave">El porcentaje máximo que se puede aplicar en una venta.</p>
          </div>
        </div>
        <form id="form-tope" class="formulario-tope" novalidate>
          <div class="campo">
            <label for="tope">Porcentaje máximo</label>
            <input id="tope" name="porcentaje" type="number" min="0" max="100" step="0.01" inputmode="decimal" required />
            <p class="error" id="error-tope" aria-live="polite"></p>
          </div>
          <button class="btn btn-primario" type="submit" disabled>Guardar tope</button>
        </form>
        <p id="aviso-tope" aria-live="polite"></p>
      </section>

      <section class="tarjeta seccion" aria-labelledby="t-descuentos">
        <div class="seccion-cabecera">
          <h2 id="t-descuentos">Descuentos</h2>
          <button class="btn btn-acento" type="button" id="btn-nuevo" disabled>${icono('i-mas', 'icono-sm')}Nuevo descuento</button>
        </div>

        <div class="herramientas herramientas-descuentos">
          <div class="campo">
            <label for="filtro-alcance">Aplicar a</label>
            <select id="filtro-alcance">
              <option value="">Todos los alcances</option>
              <option value="venta">Toda la venta</option>
              <option value="categoria">Categoría</option>
              <option value="producto">Producto</option>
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
          <label class="opcion-filtro" for="filtro-vigentes">
            <input id="filtro-vigentes" type="checkbox" />
            Solo vigentes
          </label>
        </div>

        <div id="aviso" aria-live="polite"></div>
        <div id="listado"></div>
        <div id="paginacion"></div>
      </section>
    `,
  });

const alcanceTexto = (descuento) => {
  if (descuento.alcance === 'categoria') return `Categoría: ${esc(descuento.categoria?.nombre ?? 'No disponible')}`;
  if (descuento.alcance === 'producto') return `Producto: ${esc(descuento.producto?.nombre ?? 'No disponible')}`;
  return 'Toda la venta';
};

const rangoVigencia = (descuento) => {
  const fecha = (valor) => FORMATO_FECHA.format(new Date(`${valor}T12:00:00-05:00`));
  const desde = descuento.vigenteDesde ? fecha(descuento.vigenteDesde) : 'Sin inicio';
  const hasta = descuento.vigenteHasta ? fecha(descuento.vigenteHasta) : 'Sin vencimiento';
  return `${esc(desde)} – ${esc(hasta)}`;
};

const estadoHtml = (activo) =>
  `<span class="insignia ${activo ? 'insignia-ok' : 'insignia-agotado'}">${activo ? 'Activo' : 'Inactivo'}</span>`;

const COLUMNAS = [
  { titulo: 'Descuento', celda: (descuento) => `<strong>${esc(descuento.nombre)}</strong><br><span class="texto-suave">${esc(descuento.porcentaje)} %</span>` },
  { titulo: 'Alcance', celda: alcanceTexto },
  { titulo: 'Vigencia', celda: rangoVigencia },
  { titulo: 'Estado', celda: (descuento) => estadoHtml(descuento.activo) },
  {
    titulo: 'Acciones',
    sinTitulo: true,
    clase: 'acciones',
    celda: (descuento) => `
      <button class="btn btn-pequeno btn-secundario" type="button" data-accion="editar" data-id="${descuento.id}">Editar</button>
      <button class="btn btn-pequeno ${descuento.activo ? 'btn-peligro' : 'btn-primario'}" type="button" data-accion="estado" data-id="${descuento.id}">
        ${descuento.activo ? 'Inactivar' : 'Activar'}
      </button>`,
  },
];

function avisar(contenedor, texto, tipo = 'exito') {
  if (!texto) {
    contenedor.innerHTML = '';
    return;
  }
  contenedor.innerHTML = `<p class="mensaje mensaje-${tipo}" role="${tipo === 'error' ? 'alert' : 'status'}">${esc(texto)}</p>`;
}

function pintarListado() {
  $('#listado').innerHTML = tablaHtml({
    titulo: 'Descuentos',
    columnas: COLUMNAS,
    filas: estado.descuentos,
    vacio: 'No hay descuentos que coincidan con los filtros.',
  });
  $('#paginacion').innerHTML = paginacionHtml(estado.meta, 'descuentos');
}

async function cargarDescuentos() {
  if (!esPantallaActual()) return;
  const vista = estado;
  const turno = ++vista.peticion;
  const parametros = new URLSearchParams({
    pagina: String(vista.pagina),
    limite: String(DESCUENTOS_POR_PAGINA),
  });
  if (vista.buscar) parametros.set('buscar', vista.buscar);
  if (vista.alcance) parametros.set('alcance', vista.alcance);
  if (vista.activo) parametros.set('activo', vista.activo);
  if (vista.soloVigentes) parametros.set('soloVigentes', 'true');

  try {
    const respuesta = await api(`/descuentos?${parametros}`);
    if (vista !== estado || !esPantallaActual() || turno !== vista.peticion) return;
    if (respuesta.data.length === 0 && respuesta.meta.total > 0 && vista.pagina > 1) {
      vista.pagina = Math.max(respuesta.meta.totalPaginas, 1);
      await cargarDescuentos();
      return;
    }
    vista.descuentos = respuesta.data;
    vista.meta = respuesta.meta;
    pintarListado();
  } catch (error) {
    if (vista !== estado || !esPantallaActual() || turno !== vista.peticion) return;
    if (error.codigo !== 'NO_AUTENTICADO') avisar($('#aviso'), mensajeDe(error), 'error');
  }
}

async function cargarTope() {
  const vista = estado;
  try {
    const { data } = await api('/parametros/descuento-maximo');
    if (vista !== estado || !esPantallaActual()) return;
    estado.tope = data.porcentaje;
    $('#tope').value = String(data.porcentaje);
    $('#form-tope button[type="submit"]').disabled = false;
    $('#btn-nuevo').disabled = false;
  } catch (error) {
    if (vista === estado && esPantallaActual() && error.codigo !== 'NO_AUTENTICADO') {
      avisar($('#aviso-tope'), mensajeDe(error), 'error');
    }
  }
}

async function cargarCategorias() {
  if (estado.categorias) return estado.categorias;
  const { data } = await api('/categorias');
  estado.categorias = data;
  return data;
}

async function cargarProductos() {
  if (estado.productos) return estado.productos;
  const productos = [];
  let pagina = 1;
  let totalPaginas = 1;
  do {
    const { data, meta } = await api(`/productos?pagina=${pagina}&limite=100`);
    productos.push(...data);
    totalPaginas = meta.totalPaginas;
    pagina += 1;
  } while (pagina <= totalPaginas);
  estado.productos = productos;
  return productos;
}

const opcion = (id, nombre, seleccionado) =>
  `<option value="${id}"${Number(id) === Number(seleccionado) ? ' selected' : ''}>${esc(nombre)}</option>`;

function opcionesCatalogo(elementos, seleccionado) {
  return elementos.map((elemento) => opcion(elemento.id, elemento.nombre, seleccionado)).join('');
}

function mostrarReferencia(form) {
  const alcance = form.querySelector('#alcance').value;
  const categoria = form.querySelector('#grupo-categoria');
  const producto = form.querySelector('#grupo-producto');
  categoria.hidden = alcance !== 'categoria';
  producto.hidden = alcance !== 'producto';
  form.querySelector('#categoriaId').disabled = alcance !== 'categoria';
  form.querySelector('#productoId').disabled = alcance !== 'producto';
}

function leerFormulario(form) {
  const nombre = form.querySelector('#nombre').value.trim();
  const porcentajeTexto = form.querySelector('#porcentaje').value.trim().replace(',', '.');
  const porcentaje = Number(porcentajeTexto);
  const alcance = form.querySelector('#alcance').value;
  const categoriaId = form.querySelector('#categoriaId').value;
  const productoId = form.querySelector('#productoId').value;
  const vigenteDesde = form.querySelector('#vigenteDesde').value || null;
  const vigenteHasta = form.querySelector('#vigenteHasta').value || null;

  const nombreError = nombre.length < 2 || nombre.length > 100
    ? 'Escribe un nombre de 2 a 100 caracteres.'
    : '';
  const porcentajeError = !/^\d+(\.\d{1,2})?$/.test(porcentajeTexto) || porcentaje <= 0 || porcentaje > 100
    ? 'Escribe un porcentaje mayor que 0 y hasta 100, con máximo 2 decimales.'
    : porcentaje > estado.tope
      ? `No puede superar el tope de descuento (${estado.tope} %).`
      : '';
  const categoriaError = alcance === 'categoria' && !categoriaId ? 'Selecciona una categoría.' : '';
  const productoError = alcance === 'producto' && !productoId ? 'Selecciona un producto.' : '';
  const fechasError = vigenteDesde && vigenteHasta && vigenteHasta < vigenteDesde
    ? 'La fecha final no puede ser anterior a la inicial.'
    : '';

  const validos = [
    marcar(form, 'nombre', nombreError),
    marcar(form, 'porcentaje', porcentajeError),
    marcar(form, 'alcance', ['venta', 'categoria', 'producto'].includes(alcance) ? '' : 'Selecciona un alcance válido.'),
    marcar(form, 'categoriaId', categoriaError),
    marcar(form, 'productoId', productoError),
    marcar(form, 'vigenteDesde', ''),
    marcar(form, 'vigenteHasta', fechasError),
  ];
  if (validos.includes(false)) return null;

  return {
    nombre,
    porcentaje,
    alcance,
    ...(alcance === 'categoria' ? { categoriaId: Number(categoriaId) } : {}),
    ...(alcance === 'producto' ? { productoId: Number(productoId) } : {}),
    vigenteDesde,
    vigenteHasta,
  };
}

async function abrirFormulario(descuento = null) {
  const vista = estado;
  try {
    const [categorias, productos] = await Promise.all([cargarCategorias(), cargarProductos()]);
    if (vista !== estado || !esPantallaActual()) return;
    const categoriasHtml = opcionesCatalogo(categorias, descuento?.categoria?.id);
    const productosDisponibles = [...productos];
    if (
      descuento?.producto &&
      !productosDisponibles.some((producto) => producto.id === descuento.producto.id)
    ) {
      productosDisponibles.push(descuento.producto);
    }
    const productosHtml = opcionesCatalogo(productosDisponibles, descuento?.producto?.id);
    abrirModal({
      contenedor: raiz,
      titulo: descuento ? `Editar ${esc(descuento.nombre)}` : 'Crear descuento',
      textoAccion: descuento ? 'Guardar cambios' : 'Crear descuento',
      campoConflicto: 'nombre',
      cuerpo: `
        <div class="campo">
          <label for="nombre">Nombre</label>
          <input id="nombre" name="nombre" type="text" maxlength="100" value="${esc(descuento?.nombre ?? '')}" required />
          <p class="error" id="error-nombre" aria-live="polite"></p>
        </div>
        <div class="campo">
          <label for="porcentaje">Porcentaje (%)</label>
          <input id="porcentaje" name="porcentaje" type="number" min="0.01" max="${esc(estado.tope)}" step="0.01" inputmode="decimal" value="${esc(descuento?.porcentaje ?? '')}" required />
          <p class="error" id="error-porcentaje" aria-live="polite"></p>
        </div>
        <div class="campo">
          <label for="alcance">Aplicar a</label>
          <select id="alcance" name="alcance">
            <option value="venta"${descuento?.alcance === 'venta' || !descuento ? ' selected' : ''}>Toda la venta</option>
            <option value="categoria"${descuento?.alcance === 'categoria' ? ' selected' : ''}>Una categoría</option>
            <option value="producto"${descuento?.alcance === 'producto' ? ' selected' : ''}>Un producto</option>
          </select>
          <p class="error" id="error-alcance" aria-live="polite"></p>
        </div>
        <div class="campo descuento-referencia" id="grupo-categoria" hidden>
          <label for="categoriaId">Categoría</label>
          <select id="categoriaId" name="categoriaId">
            <option value="">Selecciona una categoría</option>${categoriasHtml}
          </select>
          <p class="error" id="error-categoriaId" aria-live="polite"></p>
        </div>
        <div class="campo descuento-referencia" id="grupo-producto" hidden>
          <label for="productoId">Producto</label>
          <select id="productoId" name="productoId">
            <option value="">Selecciona un producto</option>${productosHtml}
          </select>
          <p class="error" id="error-productoId" aria-live="polite"></p>
        </div>
        <div class="campo">
          <label for="vigenteDesde">Vigente desde (opcional)</label>
          <input id="vigenteDesde" name="vigenteDesde" type="date" value="${esc(descuento?.vigenteDesde ?? '')}" />
          <p class="error" id="error-vigenteDesde" aria-live="polite"></p>
        </div>
        <div class="campo">
          <label for="vigenteHasta">Vigente hasta (opcional)</label>
          <input id="vigenteHasta" name="vigenteHasta" type="date" value="${esc(descuento?.vigenteHasta ?? '')}" />
          <p class="error" id="error-vigenteHasta" aria-live="polite"></p>
        </div>`,
      alAbrir: (form) => {
        form.querySelector('#alcance').addEventListener('change', () => mostrarReferencia(form));
        mostrarReferencia(form);
      },
      alConfirmar: async (form) => {
        const datos = leerFormulario(form);
        if (!datos) return '';
        await api(descuento ? `/descuentos/${descuento.id}` : '/descuentos', {
          metodo: descuento ? 'PUT' : 'POST',
          cuerpo: datos,
        });
        return descuento ? 'Descuento actualizado correctamente.' : 'Descuento creado correctamente.';
      },
      alExito: async (texto) => {
        avisar($('#aviso'), texto);
        await cargarDescuentos();
      },
    });
  } catch (error) {
    if (vista === estado && esPantallaActual() && error.codigo !== 'NO_AUTENTICADO') {
      avisar($('#aviso'), mensajeDe(error), 'error');
    }
  }
}

function abrirConfirmacionEstado(descuento) {
  const nuevoEstado = !descuento.activo;
  abrirModal({
    contenedor: raiz,
    titulo: `${nuevoEstado ? 'Activar' : 'Inactivar'} ${esc(descuento.nombre)}`,
    textoAccion: nuevoEstado ? 'Activar descuento' : 'Inactivar descuento',
    claseAccion: nuevoEstado ? 'btn-primario' : 'btn-peligro',
    cuerpo: '<p>El descuento no se elimina; puedes volver a cambiar su estado después.</p>',
    alConfirmar: async () => {
      await api(`/descuentos/${descuento.id}/estado`, {
        metodo: 'PATCH',
        cuerpo: { activo: nuevoEstado },
      });
      return `Descuento ${nuevoEstado ? 'activado' : 'inactivado'} correctamente.`;
    },
    alExito: async (texto) => {
      avisar($('#aviso'), texto);
      await cargarDescuentos();
    },
  });
}

async function guardarTope(evento) {
  evento.preventDefault();
  const vista = estado;
  const form = evento.currentTarget;
  const entrada = form.querySelector('#tope');
  const porcentajeTexto = entrada.value.trim().replace(',', '.');
  const porcentaje = Number(porcentajeTexto);
  const valido = marcar(
    form,
    'tope',
    !/^\d+(\.\d{1,2})?$/.test(porcentajeTexto) || porcentaje < 0 || porcentaje > 100
      ? 'Escribe un porcentaje de 0 a 100, con máximo 2 decimales.'
      : ''
  );
  if (!valido) return;

  const boton = form.querySelector('button[type="submit"]');
  boton.disabled = true;
  avisar($('#aviso-tope'), '');
  try {
    const { data } = await api('/parametros/descuento-maximo', {
      metodo: 'PUT',
      cuerpo: { porcentaje },
    });
    if (vista !== estado || !esPantallaActual()) return;
    estado.tope = data.porcentaje;
    avisar($('#aviso-tope'), 'Tope actualizado correctamente.');
  } catch (error) {
    if (vista === estado && esPantallaActual() && error.codigo !== 'NO_AUTENTICADO') {
      avisar($('#aviso-tope'), mensajeDe(error), 'error');
    }
  } finally {
    boton.disabled = false;
  }
}

export function mostrarDescuentos(contenedor, usuario) {
  raiz = contenedor;
  estado = {
    buscar: '',
    alcance: '',
    activo: '',
    soloVigentes: false,
    pagina: 1,
    peticion: 0,
    descuentos: [],
    categorias: null,
    productos: null,
    tope: 10,
    meta: { total: 0, pagina: 1, limite: DESCUENTOS_POR_PAGINA, totalPaginas: 0 },
  };
  raiz.innerHTML = plantilla(usuario);
  activarCascaron(raiz);

  $('#form-tope').addEventListener('submit', guardarTope);
  $('#btn-nuevo').addEventListener('click', () => abrirFormulario());

  let temporizador;
  $('#buscar').addEventListener('input', (evento) => {
    clearTimeout(temporizador);
    const vista = estado;
    temporizador = setTimeout(() => {
      if (vista !== estado || !esPantallaActual()) return;
      vista.buscar = evento.target.value.trim();
      vista.pagina = 1;
      cargarDescuentos();
    }, ESPERA_BUSQUEDA_MS);
  });

  $('#filtro-alcance').addEventListener('change', (evento) => {
    estado.alcance = evento.target.value;
    estado.pagina = 1;
    cargarDescuentos();
  });
  $('#filtro-activo').addEventListener('change', (evento) => {
    estado.activo = evento.target.value;
    estado.pagina = 1;
    cargarDescuentos();
  });
  $('#filtro-vigentes').addEventListener('change', (evento) => {
    estado.soloVigentes = evento.target.checked;
    estado.pagina = 1;
    cargarDescuentos();
  });

  activarPaginacion($('#paginacion'), (numero) => {
    estado.pagina = numero;
    cargarDescuentos();
  });
  $('#listado').addEventListener('click', (evento) => {
    const boton = evento.target.closest('button[data-accion]');
    if (!boton) return;
    const descuento = estado.descuentos.find((item) => item.id === Number(boton.dataset.id));
    if (!descuento) return;
    if (boton.dataset.accion === 'editar') abrirFormulario(descuento);
    else abrirConfirmacionEstado(descuento);
  });

  pintarListado();
  cargarTope();
  cargarDescuentos();
}
