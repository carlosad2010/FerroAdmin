import { api, ErrorApi } from './api.js';
import { cascaronHtml, activarCascaron } from './componentes/cascaron.js';
import { esc, fechaCorta, icono } from './componentes/formato.js';
import { abrirModal, marcar } from './componentes/modal.js';
import { tablaHtml, paginacionHtml, activarPaginacion } from './componentes/tabla.js';

const PEDIDOS_POR_PAGINA = 20;
const ESPERA_BUSQUEDA_MS = 300;
const ESTADOS = [
  ['borrador', 'Borrador'],
  ['enviado', 'Enviado'],
  ['recibido_parcial', 'Recibido parcial'],
  ['recibido', 'Recibido'],
  ['cancelado', 'Cancelado'],
];

let raiz;
let estado;
const $ = (selector) => raiz.querySelector(selector);

const mensajeDe = (error) =>
  error instanceof ErrorApi ? error.message : 'Ocurrió un error inesperado.';

const esPantallaActual = () => location.hash.split('?')[0] === '#/pedidos';

const plantilla = (usuario) =>
  cascaronHtml({
    usuario,
    rutaActual: '/pedidos',
    buscador: { etiqueta: 'Buscar pedido', placeholder: 'Buscar por número', maxlength: 30 },
    contenido: `
      <div class="cabecera-pagina">
        <h1>Pedidos</h1>
        <p>Pedidos a proveedores y seguimiento de entregas</p>
      </div>

      <section class="tarjeta seccion" aria-labelledby="t-pedidos">
        <div class="seccion-cabecera">
          <h2 id="t-pedidos">Pedidos a proveedores</h2>
          <button class="btn btn-acento" type="button" id="btn-nuevo">${icono('i-mas', 'icono-sm')}Nuevo pedido</button>
        </div>

        <div class="herramientas">
          <div class="campo">
            <label for="filtro-estado">Estado</label>
            <select id="filtro-estado">
              <option value="">Todos los estados</option>
              ${ESTADOS.map(([valor, texto]) => `<option value="${valor}">${texto}</option>`).join('')}
            </select>
          </div>
          <div class="campo">
            <label for="filtro-proveedor">Proveedor</label>
            <select id="filtro-proveedor">
              <option value="">Todos los proveedores</option>
            </select>
          </div>
          <div class="campo">
            <label for="filtro-desde">Desde</label>
            <input id="filtro-desde" type="date" />
          </div>
          <div class="campo">
            <label for="filtro-hasta">Hasta</label>
            <input id="filtro-hasta" type="date" />
          </div>
        </div>

        <div id="aviso" aria-live="polite"></div>
        <div id="listado"></div>
        <div id="paginacion"></div>
      </section>
    `,
  });

const textoEstado = (estadoPedido) =>
  ESTADOS.find(([valor]) => valor === estadoPedido)?.[1] ?? estadoPedido;

const insigniaEstado = (estadoPedido) => {
  const clase = estadoPedido === 'recibido'
    ? 'insignia-ok'
    : estadoPedido === 'recibido_parcial' || estadoPedido === 'enviado'
      ? 'insignia-bajo'
      : estadoPedido === 'cancelado'
        ? 'insignia-agotado'
        : '';
  return `<span class="insignia ${clase}">${esc(textoEstado(estadoPedido))}</span>`;
};

function botonesAccion(pedido) {
  const acciones = [
    `<button class="btn btn-pequeno btn-secundario" type="button" data-accion="detalle" data-id="${pedido.id}">Ver</button>`,
  ];
  if (pedido.estado === 'borrador') {
    acciones.push(`<button class="btn btn-pequeno btn-secundario" type="button" data-accion="editar" data-id="${pedido.id}">Editar</button>`);
  }
  if (
    (pedido.estado === 'borrador' || (pedido.estado === 'enviado' && pedido.correoEnviado === false)) &&
    estado.usuario.permisos?.includes('pedidos:enviar')
  ) {
    acciones.push(`<button class="btn btn-pequeno btn-primario" type="button" data-accion="enviar" data-id="${pedido.id}">${pedido.estado === 'borrador' ? 'Enviar' : 'Reenviar correo'}</button>`);
  }
  if (
    (pedido.estado === 'borrador' || pedido.estado === 'enviado') &&
    estado.usuario.permisos?.includes('pedidos:cancelar')
  ) {
    acciones.push(`<button class="btn btn-pequeno btn-peligro" type="button" data-accion="cancelar" data-id="${pedido.id}">Cancelar</button>`);
  }
  if (
    pedido.estado === 'recibido_parcial' &&
    estado.usuario.permisos?.includes('pedidos:cancelar')
  ) {
    acciones.push(`<button class="btn btn-pequeno btn-primario" type="button" data-accion="cerrar" data-id="${pedido.id}">Cerrar pedido</button>`);
  }
  if (
    (pedido.estado === 'enviado' || pedido.estado === 'recibido_parcial') &&
    estado.usuario.permisos?.includes('ingresos:crear')
  ) {
    acciones.push(`<a class="btn btn-pequeno btn-primario" href="#/inventario/ingresos/nuevo?pedido=${pedido.id}">Recibir mercancía</a>`);
  }
  return acciones.join('');
}

const COLUMNAS = [
  {
    titulo: 'Pedido',
    celda: (pedido) => `<strong>${esc(pedido.numero)}</strong><br><span class="texto-suave">${esc(pedido.creadoPor?.nombre ?? '')}</span>`,
  },
  { titulo: 'Proveedor', celda: (pedido) => esc(pedido.proveedor?.nombre ?? 'No disponible') },
  { titulo: 'Estado', celda: (pedido) => insigniaEstado(pedido.estado) },
  { titulo: 'Correo', celda: (pedido) => pedido.correoEnviado === null ? 'No enviado' : pedido.correoEnviado ? 'Enviado' : 'Falló; se puede reenviar' },
  { titulo: 'Creado', celda: (pedido) => esc(fechaCorta(pedido.creadoEn)) },
  {
    titulo: 'Acciones',
    sinTitulo: true,
    clase: 'acciones',
    celda: botonesAccion,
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

function avisarFormulario(form, texto, tipo = 'exito') {
  const aviso = form.querySelector('#aviso-formulario');
  if (!texto) {
    aviso.innerHTML = '';
    return;
  }
  aviso.innerHTML = `<p class="mensaje mensaje-${tipo}" role="${tipo === 'error' ? 'alert' : 'status'}">${esc(texto)}</p>`;
}

function pintarListado() {
  $('#listado').innerHTML = tablaHtml({
    titulo: 'Pedidos a proveedores',
    columnas: COLUMNAS,
    filas: estado.pedidos,
    vacio: 'No hay pedidos que coincidan con los filtros.',
  });
  $('#paginacion').innerHTML = paginacionHtml(estado.meta, 'pedidos');
}

async function cargarPedidos() {
  if (!esPantallaActual()) return;
  const vista = estado;
  const turno = ++vista.peticion;
  const desde = $('#filtro-desde').value;
  const hasta = $('#filtro-hasta').value;
  if (desde && hasta && hasta < desde) {
    avisar('La fecha «Hasta» no puede ser anterior a «Desde».', 'error');
    return;
  }

  const parametros = new URLSearchParams({
    pagina: String(vista.pagina),
    limite: String(PEDIDOS_POR_PAGINA),
  });
  if (vista.buscar) parametros.set('buscar', vista.buscar);
  if (vista.filtroEstado) parametros.set('estado', vista.filtroEstado);
  if (vista.proveedorId) parametros.set('proveedorId', vista.proveedorId);
  if (desde) parametros.set('desde', desde);
  if (hasta) parametros.set('hasta', hasta);

  try {
    const respuesta = await api(`/pedidos?${parametros}`);
    if (vista !== estado || !esPantallaActual() || turno !== vista.peticion) return;
    if (respuesta.data.length === 0 && respuesta.meta.total > 0 && vista.pagina > 1) {
      vista.pagina = Math.max(respuesta.meta.totalPaginas, 1);
      await cargarPedidos();
      return;
    }
    vista.pedidos = respuesta.data;
    vista.meta = respuesta.meta;
    pintarListado();
  } catch (error) {
    if (vista !== estado || !esPantallaActual() || turno !== vista.peticion) return;
    if (error.codigo !== 'NO_AUTENTICADO') avisar(mensajeDe(error), 'error');
  }
}

async function cargarProveedores() {
  const vista = estado;
  if (vista.proveedores) return vista.proveedores;
  const proveedores = [];
  let pagina = 1;
  let totalPaginas = 1;
  do {
    const { data, meta } = await api(`/proveedores?pagina=${pagina}&limite=100`);
    proveedores.push(...data);
    totalPaginas = meta.totalPaginas;
    pagina += 1;
  } while (pagina <= totalPaginas);
  if (vista !== estado) return proveedores;
  vista.proveedores = proveedores;
  if (esPantallaActual()) pintarFiltroProveedores();
  return proveedores;
}

function pintarFiltroProveedores() {
  const filtro = $('#filtro-proveedor');
  const proveedorSeleccionado = filtro.value;
  const opciones = estado.proveedores
    .map((proveedor) => `<option value="${proveedor.id}">${esc(proveedor.nombre)}</option>`)
    .join('');
  filtro.innerHTML = `<option value="">Todos los proveedores</option>${opciones}`;
  filtro.value = proveedorSeleccionado;
}

async function cargarProductos() {
  const vista = estado;
  if (vista.productos) return vista.productos;
  const productos = [];
  let pagina = 1;
  let totalPaginas = 1;
  do {
    const { data, meta } = await api(`/productos?pagina=${pagina}&limite=100`);
    productos.push(...data);
    totalPaginas = meta.totalPaginas;
    pagina += 1;
  } while (pagina <= totalPaginas);
  if (vista === estado) vista.productos = productos;
  return productos;
}

const opcionesProducto = (productos, seleccionado) =>
  productos
    .map((producto) =>
      `<option value="${producto.id}"${Number(producto.id) === Number(seleccionado) ? ' selected' : ''}>${esc(producto.nombre)} (ID ${producto.id})</option>`
    )
    .join('');

function agregarLinea(form, productos, productoId = '', cantidad = '') {
  const indice = Number(form.dataset.siguienteLinea ?? 0) + 1;
  form.dataset.siguienteLinea = String(indice);
  const listado = form.querySelector('#lineas');
  listado.insertAdjacentHTML('beforeend', `
    <fieldset class="pedido-linea" data-linea>
      <legend>Producto ${listado.querySelectorAll('[data-linea]').length + 1}</legend>
      <div class="campo">
        <label for="producto-${indice}">Producto</label>
        <select id="producto-${indice}" name="productoId">
          <option value="">Selecciona un producto</option>
          ${opcionesProducto(productos, productoId)}
        </select>
        <p class="error" id="error-producto-${indice}" aria-live="polite"></p>
      </div>
      <div class="campo">
        <label for="cantidad-${indice}">Cantidad</label>
        <input id="cantidad-${indice}" name="cantidad" type="number" min="1" step="1" inputmode="numeric" value="${esc(cantidad)}" />
        <p class="error" id="error-cantidad-${indice}" aria-live="polite"></p>
      </div>
      <button class="btn btn-secundario btn-pequeno" type="button" data-quitar-linea>Quitar producto</button>
    </fieldset>`);
}

function leerPedido(form) {
  const proveedorId = form.querySelector('#proveedorId').value;
  const notas = form.querySelector('#notas').value.trim();
  const lineas = [...form.querySelectorAll('[data-linea]')];
  const productosVistos = new Set();
  let valido = marcar(form, 'proveedorId', proveedorId ? '' : 'Selecciona un proveedor activo.');
  valido = marcar(form, 'notas', notas.length <= 500 ? '' : 'Las notas no pueden superar 500 caracteres.') && valido;

  const items = lineas.map((linea) => {
    const producto = linea.querySelector('[name="productoId"]');
    const cantidad = linea.querySelector('[name="cantidad"]');
    const productoId = Number(producto.value);
    const unidades = Number(cantidad.value);
    const repetido = productoId > 0 && productosVistos.has(productoId);
    if (productoId > 0) productosVistos.add(productoId);

    const productoValido = marcar(
      form,
      producto.id,
      productoId > 0 ? (repetido ? 'No repitas un producto en el mismo pedido.' : '') : 'Selecciona un producto.'
    );
    const cantidadValida = marcar(
      form,
      cantidad.id,
      Number.isInteger(unidades) && unidades >= 1 ? '' : 'La cantidad debe ser un entero mayor o igual a 1.'
    );
    valido = productoValido && cantidadValida && valido;
    return { productoId, cantidad: unidades };
  });

  if (items.length === 0) {
    avisarFormulario(form, 'Agrega al menos un producto al pedido.', 'error');
    return null;
  }
  if (!valido) return null;
  avisarFormulario(form, '');
  return {
    proveedorId: Number(proveedorId),
    notas: notas || null,
    items,
  };
}

async function sugerirProductos(form, productos) {
  const proveedorId = form.querySelector('#proveedorId').value;
  if (!proveedorId) {
    avisarFormulario(form, 'Selecciona un proveedor antes de buscar sugerencias.', 'error');
    return;
  }
  const boton = form.querySelector('[data-sugerir]');
  boton.disabled = true;
  try {
    const parametros = new URLSearchParams({
      estado: 'bajo',
      proveedorId,
      pagina: '1',
      limite: '100',
    });
    const sugerencias = [];
    let pagina = 1;
    let totalPaginas = 1;
    do {
      parametros.set('pagina', String(pagina));
      const { data, meta } = await api(`/productos?${parametros}`);
      sugerencias.push(...data);
      totalPaginas = meta.totalPaginas;
      pagina += 1;
    } while (pagina <= totalPaginas);
    if (form.isConnected === false) return;
    const existentes = new Set(
      [...form.querySelectorAll('[data-linea] [name="productoId"]')]
        .map((select) => Number(select.value))
        .filter((id) => id > 0)
    );
    const nuevos = sugerencias.filter((producto) => !existentes.has(producto.id));
    nuevos.forEach((producto) => agregarLinea(form, productos, producto.id, '1'));
    avisarFormulario(form, nuevos.length ? `${nuevos.length} producto(s) con stock bajo agregados como sugerencia.` : 'No hay productos con stock bajo para este proveedor.');
  } catch (error) {
    if (error.codigo !== 'NO_AUTENTICADO' && form.isConnected) avisarFormulario(form, mensajeDe(error), 'error');
  } finally {
    if (form.isConnected) boton.disabled = false;
  }
}

async function abrirFormulario(pedido = null) {
  const vista = estado;
  try {
    const [proveedores, productos] = await Promise.all([cargarProveedores(), cargarProductos()]);
    if (vista !== estado || !esPantallaActual()) return;

    const proveedoresActivos = proveedores.filter((proveedor) => proveedor.activo);
    const productosDisponibles = [...productos];
    for (const linea of pedido?.lineas ?? []) {
      if (!productosDisponibles.some((producto) => producto.id === linea.productoId)) {
        productosDisponibles.push({ id: linea.productoId, nombre: linea.nombre });
      }
    }
    const listaProveedores = proveedoresActivos
      .map((proveedor) => `<option value="${proveedor.id}"${proveedor.id === pedido?.proveedor?.id ? ' selected' : ''}>${esc(proveedor.nombre)}</option>`)
      .join('');

    abrirModal({
      contenedor: raiz,
      titulo: pedido ? `Editar ${esc(pedido.numero)}` : 'Crear pedido',
      textoAccion: pedido ? 'Guardar borrador' : 'Crear borrador',
      cuerpo: `
        <div class="campo">
          <label for="proveedorId">Proveedor</label>
          <select id="proveedorId" name="proveedorId">
            <option value="">Selecciona un proveedor activo</option>${listaProveedores}
          </select>
          <p class="error" id="error-proveedorId" aria-live="polite"></p>
        </div>
        <div class="campo">
          <label for="notas">Notas para el proveedor (opcional)</label>
          <textarea id="notas" name="notas" maxlength="500" rows="3">${esc(pedido?.notas ?? '')}</textarea>
          <p class="error" id="error-notas" aria-live="polite"></p>
        </div>
        <div class="seccion-cabecera">
          <h3>Productos y cantidades</h3>
          <button class="btn btn-secundario btn-pequeno" type="button" data-agregar-linea>Agregar producto</button>
        </div>
        <button class="btn btn-secundario btn-pequeno" type="button" data-sugerir>Sugerir productos con stock bajo</button>
        <div id="aviso-formulario" aria-live="polite"></div>
        <div id="lineas"></div>`,
      alAbrir: (form) => {
        const lineas = pedido?.lineas?.length ? pedido.lineas : [{ productoId: '', cantidad: '' }];
        lineas.forEach((linea) => agregarLinea(form, productosDisponibles, linea.productoId, linea.cantidad));
        form.addEventListener('click', (evento) => {
          if (evento.target.closest('[data-agregar-linea]')) {
            agregarLinea(form, productosDisponibles);
          }
          const quitar = evento.target.closest('[data-quitar-linea]');
          if (!quitar) return;
          const todas = form.querySelectorAll('[data-linea]');
          const linea = quitar.closest('[data-linea]');
          if (todas.length === 1) {
            linea.querySelector('select').value = '';
            linea.querySelector('input').value = '';
          } else {
            linea.remove();
          }
        });
        form.querySelector('[data-sugerir]').addEventListener('click', () => sugerirProductos(form, productosDisponibles));
      },
      alConfirmar: async (form) => {
        const datos = leerPedido(form);
        if (!datos) return '';
        await api(pedido ? `/pedidos/${pedido.id}` : '/pedidos', {
          metodo: pedido ? 'PUT' : 'POST',
          cuerpo: datos,
        });
        return pedido ? 'Borrador actualizado correctamente.' : 'Pedido creado como borrador.';
      },
      alExito: async (texto) => {
        if (vista !== estado || !esPantallaActual()) return;
        avisar(texto);
        await cargarPedidos();
      },
    });
  } catch (error) {
    if (vista === estado && esPantallaActual() && error.codigo !== 'NO_AUTENTICADO') {
      avisar(mensajeDe(error), 'error');
    }
  }
}

async function mostrarDetalle(pedido) {
  const vista = estado;
  try {
    const { data } = await api(`/pedidos/${pedido.id}`);
    if (vista !== estado || !esPantallaActual()) return;
    const lineas = data.lineas ?? [];
    const tablaLineas = tablaHtml({
      titulo: 'Productos del pedido',
      columnas: [
        { titulo: 'Producto', celda: (linea) => esc(linea.nombre) },
        { titulo: 'Pedido', clase: 'numero', celda: (linea) => linea.cantidad },
        { titulo: 'Recibido', clase: 'numero', celda: (linea) => linea.cantidadRecibida },
        { titulo: 'Pendiente', clase: 'numero', celda: (linea) => linea.pendiente },
      ],
      filas: lineas,
      vacio: 'Este pedido no tiene productos.',
    });
    abrirModal({
      contenedor: raiz,
      titulo: `Pedido ${esc(data.numero)}`,
      textoAccion: 'Cerrar detalle',
      cuerpo: `
        <p><strong>Proveedor:</strong> ${esc(data.proveedor?.nombre ?? 'No disponible')}</p>
        <p><strong>Estado:</strong> ${esc(textoEstado(data.estado))}</p>
        <p><strong>Creado:</strong> ${esc(fechaCorta(data.creadoEn))}</p>
        <p><strong>Correo:</strong> ${data.correoEnviado === null ? 'Pendiente de envío' : data.correoEnviado ? 'Enviado' : 'Falló; se puede reenviar'}</p>
        <p><strong>Notas:</strong> ${esc(data.notas || 'Sin notas')}</p>
        ${tablaLineas}`,
      alConfirmar: async () => 'Detalle cerrado.',
    });
  } catch (error) {
    if (vista === estado && esPantallaActual() && error.codigo !== 'NO_AUTENTICADO') {
      avisar(mensajeDe(error), 'error');
    }
  }
}

function confirmarAccion(pedido, accion) {
  const vista = estado;
  const configuracion = {
    enviar: {
      titulo: `${pedido.estado === 'enviado' ? 'Reenviar correo de' : 'Enviar'} ${esc(pedido.numero)}`,
      texto: pedido.estado === 'enviado'
        ? `Se volverá a enviar el pedido a ${esc(pedido.proveedor?.correo ?? 'su proveedor')}.`
        : `Se enviará el pedido a ${esc(pedido.proveedor?.correo ?? 'su proveedor')}.`,
      boton: pedido.estado === 'enviado' ? 'Reenviar correo' : 'Enviar pedido',
      ruta: 'enviar',
      exito: pedido.estado === 'enviado' ? 'Correo reenviado correctamente.' : 'Pedido enviado al proveedor.',
    },
    cancelar: {
      titulo: `Cancelar ${esc(pedido.numero)}`,
      texto: 'El pedido quedará cancelado. Si ya fue enviado, la operación requiere que no tenga ingresos vigentes.',
      boton: 'Cancelar pedido',
      ruta: 'cancelar',
      exito: 'Pedido cancelado correctamente.',
    },
    cerrar: {
      titulo: `Cerrar ${esc(pedido.numero)}`,
      texto: 'Se cerrará como recibido y se descartarán las cantidades pendientes.',
      boton: 'Cerrar pedido',
      ruta: 'cerrar',
      exito: 'Pedido cerrado correctamente.',
    },
  }[accion];
  if (!configuracion) return;

  abrirModal({
    contenedor: raiz,
    titulo: configuracion.titulo,
    textoAccion: configuracion.boton,
    claseAccion: accion === 'cancelar' ? 'btn-peligro' : 'btn-primario',
    cuerpo: `<p>${configuracion.texto}</p>`,
    alConfirmar: async () => {
      await api(`/pedidos/${pedido.id}/${configuracion.ruta}`, { metodo: 'POST' });
      return configuracion.exito;
    },
    alExito: async (texto) => {
      if (vista !== estado || !esPantallaActual()) return;
      avisar(texto);
      await cargarPedidos();
    },
  });
}

function activarFiltros() {
  let temporizador;
  $('#buscar').addEventListener('input', (evento) => {
    clearTimeout(temporizador);
    const vista = estado;
    temporizador = setTimeout(() => {
      if (vista !== estado || !esPantallaActual()) return;
      vista.buscar = evento.target.value.trim();
      vista.pagina = 1;
      cargarPedidos();
    }, ESPERA_BUSQUEDA_MS);
  });

  for (const [selector, propiedad] of [
    ['#filtro-estado', 'filtroEstado'],
    ['#filtro-proveedor', 'proveedorId'],
    ['#filtro-desde', 'desde'],
    ['#filtro-hasta', 'hasta'],
  ]) {
    $(selector).addEventListener('change', (evento) => {
      estado[propiedad] = evento.target.value;
      estado.pagina = 1;
      cargarPedidos();
    });
  }
}

export function mostrarPedidos(contenedor, usuario) {
  raiz = contenedor;
  estado = {
    usuario,
    buscar: '',
    filtroEstado: '',
    proveedorId: '',
    desde: '',
    hasta: '',
    pagina: 1,
    peticion: 0,
    pedidos: [],
    proveedores: null,
    productos: null,
    meta: { total: 0, pagina: 1, limite: PEDIDOS_POR_PAGINA, totalPaginas: 0 },
  };
  raiz.innerHTML = plantilla(usuario);
  activarCascaron(raiz);

  $('#btn-nuevo').addEventListener('click', () => abrirFormulario());
  activarFiltros();
  activarPaginacion($('#paginacion'), (numero) => {
    estado.pagina = numero;
    cargarPedidos();
  });
  $('#listado').addEventListener('click', (evento) => {
    const boton = evento.target.closest('button[data-accion]');
    if (!boton) return;
    const pedido = estado.pedidos.find((item) => item.id === Number(boton.dataset.id));
    if (!pedido) return;
    if (boton.dataset.accion === 'detalle') mostrarDetalle(pedido);
    else if (boton.dataset.accion === 'editar') abrirFormulario(pedido);
    else confirmarAccion(pedido, boton.dataset.accion);
  });

  pintarListado();
  cargarPedidos();
  const vista = estado;
  cargarProveedores().catch((error) => {
    if (vista === estado && esPantallaActual() && error.codigo !== 'NO_AUTENTICADO') {
      avisar(mensajeDe(error), 'error');
    }
  });
}
