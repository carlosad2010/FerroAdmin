// T53: Punto de venta (#/ventas). Pieza A: catálogo de productos para vender (búsqueda y categoría).
import { api, ErrorApi } from './api.js';
import { cascaronHtml, activarCascaron } from './componentes/cascaron.js';
import { esc } from './componentes/formato.js';
import { paginacionHtml, activarPaginacion } from './componentes/tabla.js';
import { calcularVenta } from './calculoVenta.js'; // T53
import { imprimirTirilla } from './tirilla.js'; // T53

const PRODUCTOS_POR_PAGINA = 12;
const ESPERA_BUSQUEDA_MS = 300;

const pesos = new Intl.NumberFormat('es-CO', {
  style: 'currency',
  currency: 'COP',
  maximumFractionDigits: 0,
});

// Clase de la insignia y texto según el estado del stock que devuelve el servidor.
const ESTADOS_STOCK = {
  disponible: ['insignia-ok', 'Disponible'],
  bajo: ['insignia-bajo', 'Stock bajo'],
  agotado: ['insignia-agotado', 'Agotado'],
};

let raiz;
let estado;
const $ = (selector) => raiz.querySelector(selector);

const mensajeDe = (error) =>
  error instanceof ErrorApi ? error.message : 'Ocurrió un error inesperado.';

const esPantallaActual = () => location.hash.split('?')[0] === '#/ventas';

const tarjetaProducto = (producto) => {
  const [clase, texto] = ESTADOS_STOCK[producto.estado] ?? ['', producto.estado];
  return `
    <article class="producto-tarjeta" data-id="${producto.id}">
      <div class="producto-imagen">
        ${producto.imagenUrl
          ? `<img src="${esc(producto.imagenUrl)}" alt="" loading="lazy" />`
          : '<span class="producto-imagen-vacia">Sin imagen</span>'}
      </div>
      <div class="producto-detalle">
        <p class="producto-categoria">${producto.categoria ? esc(producto.categoria.nombre) : 'Sin categoría'}</p>
        <h3>${esc(producto.nombre)}</h3>
        <div class="producto-resumen">
          <strong>${esc(pesos.format(producto.precio))}</strong>
          <span>${producto.stock} ${producto.stock === 1 ? 'unidad' : 'unidades'}</span>
        </div>
        <span class="insignia ${clase}">${esc(texto)}</span>
        <button type="button" class="btn btn-pequeno btn-primario" data-agregar="${producto.id}" aria-label="Agregar ${esc(producto.nombre)} al carrito"${producto.stock <= 0 ? ' disabled' : ''}>Agregar</button>
      </div>
    </article>`;
};

const plantilla = (usuario) =>
  cascaronHtml({
    usuario,
    rutaActual: '/ventas',
    buscador: { etiqueta: 'Buscar producto', placeholder: 'Buscar producto', maxlength: 100 },
    contenido: `
      <div class="cabecera-pagina">
        <h1>Ventas</h1>
        <p>Punto de venta: elige los productos y cobra</p>
      </div>

      <div class="pos">
        <section class="tarjeta seccion" aria-labelledby="t-catalogo">
          <div class="seccion-cabecera">
            <h2 id="t-catalogo">Productos</h2>
          </div>
          <div class="herramientas">
            <div class="campo">
              <label for="filtro-categoria">Categoría</label>
              <select id="filtro-categoria">
                <option value="">Todas las categorías</option>
              </select>
            </div>
          </div>
          <div id="mensaje" role="alert"></div>
          <div id="listado"></div>
          <div id="paginacion"></div>
        </section>

        <aside class="tarjeta seccion pos-carrito" aria-labelledby="t-carrito">
        <button type="button" class="pos-carrito-barra" id="carrito-barra" aria-expanded="false" aria-controls="carrito-contenido">
        <span>Carrito (<span id="carrito-cantidad">0</span>)</span>
        <strong id="carrito-total">$ 0</strong>
        <span>Ver y cobrar</span>
        </button>
        <div class="pos-carrito-contenido" id="carrito-contenido">
        <h2 id="t-carrito">Carrito</h2>          
          <div id="carrito"></div>
          <div id="aviso-venta" class="aviso-venta" aria-live="polite"></div>
          <p class="solo-lectores" id="estado-carrito" role="status"></p>
          <div class="pago" id="pago" hidden>
  <h3>Pago</h3>
  <div class="campo">
    <label for="cliente-buscar">Cliente</label>
    <input id="cliente-buscar" type="search" maxlength="100" autocomplete="off" placeholder="Nombre o documento" />
    <div id="cliente-resultados"></div>
    <p class="texto-suave" id="cliente-elegido"></p>
  </div>
  <div class="campo">
    <label for="medio-pago">Medio de pago</label>
    <select id="medio-pago">
      <option value="efectivo">Efectivo</option>
      <option value="tarjeta">Tarjeta</option>
      <option value="transferencia">Transferencia</option>
    </select>
  </div>
  <div class="campo" id="campo-recibido">
    <label for="recibido">Recibido</label>
    <input id="recibido" type="number" min="0" step="1" inputmode="numeric" />
  </div>
  <div class="campo" id="campo-referencia" hidden>
    <label for="referencia">Referencia (opcional)</label>
    <input id="referencia" maxlength="60" />
  </div>
  <p id="cambio" class="texto-suave" aria-live="polite"></p>
  <button type="button" class="btn btn-acento" id="cobrar">Cobrar</button>
</div>
</div>
        </aside>
      </div>
    `,
  });

function pintarListado() {
  $('#mensaje').innerHTML = '';
  $('#listado').innerHTML =
    estado.productos.length === 0
      ? '<p class="texto-suave">No hay productos que coincidan con la búsqueda.</p>'
      : `<div class="productos-cuadricula">${estado.productos.map(tarjetaProducto).join('')}</div>`;
  $('#paginacion').innerHTML = paginacionHtml(estado.meta, 'productos');
}

async function cargarProductos() {
  if (!esPantallaActual()) return;
  const vista = estado;
  const turno = ++vista.peticion;
  const parametros = new URLSearchParams({
    pagina: String(vista.pagina),
    limite: String(PRODUCTOS_POR_PAGINA),
  });
  if (vista.buscar) parametros.set('buscar', vista.buscar);
  if (vista.categoriaId) parametros.set('categoriaId', vista.categoriaId);

  try {
    const respuesta = await api(`/productos?${parametros}`);
    if (vista !== estado || !esPantallaActual() || turno !== vista.peticion) return;
    if (respuesta.data.length === 0 && respuesta.meta.total > 0 && vista.pagina > 1) {
      vista.pagina = Math.max(respuesta.meta.totalPaginas, 1);
      await cargarProductos();
      return;
    }
    vista.productos = respuesta.data;
    vista.meta = respuesta.meta;
    pintarListado();
  } catch (error) {
    if (vista !== estado || !esPantallaActual() || turno !== vista.peticion) return;
    if (error.codigo !== 'NO_AUTENTICADO') {
      $('#listado').innerHTML = '';
      $('#mensaje').innerHTML = `<p class="mensaje mensaje-error">${esc(mensajeDe(error))}</p>`;
    }
  }
}

async function cargarCategorias() {
  const vista = estado;
  try {
    const { data } = await api('/categorias');
    if (vista !== estado || !esPantallaActual()) return;
    const opciones = data
      .map((categoria) => `<option value="${categoria.id}">${esc(categoria.nombre)}</option>`)
      .join('');
    $('#filtro-categoria').innerHTML = `<option value="">Todas las categorías</option>${opciones}`;
  } catch (error) {
    if (vista === estado && esPantallaActual() && error.codigo !== 'NO_AUTENTICADO') {
      $('#mensaje').innerHTML = `<p class="mensaje mensaje-error">${esc(mensajeDe(error))}</p>`;
    }
  }
}

const lineaDe = (id) => estado.carrito.find((linea) => linea.productoId === id);

function agregarAlCarrito(producto) {
  const linea = lineaDe(producto.id);
  if (linea) {
    if (linea.cantidad < linea.stock) linea.cantidad += 1;
  } else if (producto.stock > 0) {
    estado.carrito.push({
      productoId: producto.id,
      nombre: producto.nombre,
      precio: producto.precio,
      tarifaIva: producto.tarifaIva,
      categoriaId: producto.categoria?.id ?? null,
      descuentoId: null,
      stock: producto.stock,
      cantidad: 1,
    });
  }
  pintarCarrito();
}

function cambiarCantidad(id, cantidad) {
  const linea = lineaDe(id);
  if (!linea) return;
  linea.cantidad = Math.min(Math.max(Math.trunc(cantidad) || 1, 1), linea.stock);
  pintarCarrito();
}

function quitarDelCarrito(id) {
  estado.carrito = estado.carrito.filter((linea) => linea.productoId !== id);
  pintarCarrito();
}

function pintarCarrito() {
  const contenedor = $('#carrito');
    const enfocado = contenedor.contains(document.activeElement) ? document.activeElement : null;
  const selectorEnfocado = enfocado
    ? ['data-quitar', 'data-menos', 'data-mas', 'data-cantidad', 'data-descuento-linea', 'data-descuento-venta']
        .filter((atributo) => enfocado.hasAttribute(atributo))
        .map((atributo) => `[${atributo}="${enfocado.getAttribute(atributo)}"]`)[0]
    : null;
  if (estado.carrito.length === 0) {
    contenedor.innerHTML = '<p class="texto-suave">Todavía no hay productos en el carrito.</p>';
    actualizarPago();
    return;
  }

  const descuentoVenta = estado.descuentos.find((d) => d.id === estado.descuentoVentaId) ?? null;
  const venta = calcularVenta(
    estado.carrito.map((linea) => ({
      ...linea,
      descuento: estado.descuentos.find((d) => d.id === linea.descuentoId) ?? null,
    })),
    descuentoVenta,
  );

  const filas = venta.lineas
    .map(
      (linea) => `
      <li class="carrito-linea">
        <div class="carrito-linea-titulo">
          <strong>${esc(linea.nombre)}</strong>
          <button type="button" class="btn btn-pequeno btn-peligro" data-quitar="${linea.productoId}" aria-label="Quitar ${esc(linea.nombre)} del carrito">Quitar</button>
        </div>
        <div class="carrito-linea-cantidad">
          <button type="button" class="btn btn-pequeno btn-secundario" data-menos="${linea.productoId}" aria-label="Restar una unidad de ${esc(linea.nombre)}"${linea.cantidad <= 1 ? ' disabled' : ''}>&minus;</button>
          <input type="number" min="1" max="${linea.stock}" value="${linea.cantidad}" data-cantidad="${linea.productoId}" aria-label="Cantidad de ${esc(linea.nombre)}" />
          <button type="button" class="btn btn-pequeno btn-secundario" data-mas="${linea.productoId}" aria-label="Sumar una unidad de ${esc(linea.nombre)}"${linea.cantidad >= linea.stock ? ' disabled' : ''}>+</button>
          <span>${esc(pesos.format(linea.subtotal))}</span>
        </div>
        ${linea.cantidad >= linea.stock ? `<p class="texto-suave">Máximo disponible: ${linea.stock}</p>` : ''}
                ${descuentosDeLinea(linea).length > 0
          ? `<label class="carrito-descuento">Descuento
              <select data-descuento-linea="${linea.productoId}">${opcionesDescuento(descuentosDeLinea(linea), linea.descuentoId)}</select>
            </label>`
          : ''}
        ${linea.descuentoValor > 0 ? `<p class="texto-suave">Descuento aplicado: ${esc(pesos.format(linea.descuentoValor))}</p>` : ''}
      </li>`,
    )
    .join('');
  contenedor.innerHTML = `
    <ul class="carrito-lista">${filas}</ul>
    ${descuentosDeVenta().length > 0
      ? `<label class="carrito-descuento">Descuento de la venta
          <select data-descuento-venta="1">${opcionesDescuento(descuentosDeVenta(), estado.descuentoVentaId)}</select>
        </label>`
      : ''}
    <dl class="carrito-totales">
      <div><dt>Subtotal</dt><dd>${esc(pesos.format(venta.subtotal))}</dd></div>
      ${venta.descuento > 0 ? `<div><dt>Descuento</dt><dd>-${esc(pesos.format(venta.descuento))}</dd></div>` : ''}
      <div><dt>IVA (estimado)</dt><dd>${esc(pesos.format(venta.iva))}</dd></div>
      <div class="carrito-total"><dt>Total</dt><dd>${esc(pesos.format(venta.total))}</dd></div>
    </dl>`;
    actualizarPago();
  if (selectorEnfocado) contenedor.querySelector(selectorEnfocado)?.focus();
}

function activarCarrito() {
  $('#listado').addEventListener('click', (evento) => {
    const boton = evento.target.closest('[data-agregar]');
    if (!boton) return;
    const producto = estado.productos.find((p) => p.id === Number(boton.dataset.agregar));
    if (producto) agregarAlCarrito(producto);
  });

  const carrito = $('#carrito');
  carrito.addEventListener('click', (evento) => {
    const boton = evento.target.closest('button');
    if (!boton) return;
    const { quitar, menos, mas } = boton.dataset;
    if (quitar) quitarDelCarrito(Number(quitar));
    if (menos) cambiarCantidad(Number(menos), lineaDe(Number(menos)).cantidad - 1);
    if (mas) cambiarCantidad(Number(mas), lineaDe(Number(mas)).cantidad + 1);
  });
  carrito.addEventListener('change', (evento) => {
    const campo = evento.target.closest('[data-cantidad]');
    if (campo) cambiarCantidad(Number(campo.dataset.cantidad), Number(campo.value));
  });
}

const descuentosDeLinea = (linea) =>
  estado.descuentos.filter(
    (d) =>
      (d.alcance === 'producto' && d.producto?.id === linea.productoId) ||
      (d.alcance === 'categoria' && linea.categoriaId !== null && d.categoria?.id === linea.categoriaId),
  );

const descuentosDeVenta = () => estado.descuentos.filter((d) => d.alcance === 'venta');

const opcionesDescuento = (lista, elegido) =>
  `<option value="">Sin descuento</option>${lista
    .map((d) => `<option value="${d.id}"${d.id === elegido ? ' selected' : ''}>${esc(d.nombre)} (${d.porcentaje} %)</option>`)
    .join('')}`;

async function cargarDescuentos() {
  const vista = estado;
  try {
    const { data } = await api('/descuentos');
    if (vista !== estado || !esPantallaActual()) return;
    const hoy = new Date().toISOString().slice(0, 10);
    vista.descuentos = data.filter(
      (d) =>
        d.activo &&
        (!d.vigenteDesde || String(d.vigenteDesde).slice(0, 10) <= hoy) &&
        (!d.vigenteHasta || String(d.vigenteHasta).slice(0, 10) >= hoy),
    );
    pintarCarrito();
  } catch (error) {
    if (vista === estado && esPantallaActual() && error.codigo !== 'NO_AUTENTICADO') {
      $('#mensaje').innerHTML = `<p class="mensaje mensaje-error">${esc(mensajeDe(error))}</p>`;
    }
  }
}

function activarDescuentos() {
  $('#carrito').addEventListener('change', (evento) => {
    const selector = evento.target.closest('select');
    if (!selector) return;
    const elegido = selector.value === '' ? null : Number(selector.value);
    if (selector.dataset.descuentoLinea) {
      const linea = lineaDe(Number(selector.dataset.descuentoLinea));
      if (linea) linea.descuentoId = elegido;
    } else if (selector.dataset.descuentoVenta) {
      estado.descuentoVentaId = elegido;
    } else {
      return;
    }
    pintarCarrito();
  });
}

const ventaActual = () =>
  calcularVenta(
    estado.carrito.map((linea) => ({
      ...linea,
      descuento: estado.descuentos.find((d) => d.id === linea.descuentoId) ?? null,
    })),
    estado.descuentos.find((d) => d.id === estado.descuentoVentaId) ?? null,
  );

function actualizarPago() {
  const pago = $('#pago');
    $('#aviso-venta').innerHTML = '';
  const unidades = estado.carrito.reduce((suma, linea) => suma + linea.cantidad, 0);
  $('#carrito-cantidad').textContent = String(unidades);
  $('#carrito-total').textContent = pesos.format(ventaActual().total);
  $('#estado-carrito').textContent =
    unidades === 0
      ? 'Carrito vacío'
      : `Carrito: ${unidades} ${unidades === 1 ? 'unidad' : 'unidades'}, total ${pesos.format(ventaActual().total)}`; 
  pago.hidden = estado.carrito.length === 0;
  if (pago.hidden) return;
  const efectivo = estado.medioPago === 'efectivo';
  $('#campo-recibido').hidden = !efectivo;
  $('#campo-referencia').hidden = efectivo;
  const total = ventaActual().total;
  let texto = '';
  if (efectivo) {
    const recibido = Number(estado.recibido);
    if (estado.recibido === '') texto = `Total a cobrar: ${pesos.format(total)}`;
    else if (recibido >= total) texto = `Cambio: ${pesos.format(recibido - total)}`;
    else texto = `Falta: ${pesos.format(total - recibido)}`;
  }
  $('#cambio').textContent = texto;
}

function pintarCliente() {
  $('#cliente-elegido').innerHTML = estado.cliente
    ? `Cliente: <strong>${esc(estado.cliente.nombre)}</strong> (${esc(estado.cliente.numeroDocumento)}) <button type="button" class="btn btn-pequeno btn-secundario" id="quitar-cliente">Quitar</button>`
    : 'Cliente: Consumidor final';
}

function pintarClientes() {
  const lista = $('#cliente-resultados');
  if (estado.clientesEncontrados.length > 0) {
    lista.innerHTML = `<ul class="cliente-resultados">${estado.clientesEncontrados
      .map((c) => `<li><button type="button" class="btn btn-secundario" data-cliente="${c.id}">${esc(c.nombre)} · ${esc(c.numeroDocumento)}</button></li>`)
      .join('')}</ul>`;
  } else {
    lista.innerHTML = estado.consultaCliente.length >= 2 ? '<p class="texto-suave">Sin resultados.</p>' : '';
  }
}

async function buscarClientes(texto) {
  const vista = estado;
  const turno = ++vista.peticionClientes;
  vista.consultaCliente = texto;
  if (texto.length < 2) {
    vista.clientesEncontrados = [];
    pintarClientes();
    return;
  }
  try {
    const parametros = new URLSearchParams({ buscar: texto, limite: '5' });
    const { data } = await api(`/clientes?${parametros}`);
    if (vista !== estado || !esPantallaActual() || turno !== vista.peticionClientes) return;
    vista.clientesEncontrados = data;
    pintarClientes();
  } catch (error) {
    if (vista === estado && esPantallaActual() && error.codigo !== 'NO_AUTENTICADO') {
      $('#cliente-resultados').innerHTML = `<p class="mensaje mensaje-error">${esc(mensajeDe(error))}</p>`;
    }
  }
}

function activarPago() {
  pintarCliente();
  let temporizador;
  $('#cliente-buscar').addEventListener('input', (evento) => {
    clearTimeout(temporizador);
    const vista = estado;
    temporizador = setTimeout(() => {
      if (vista !== estado || !esPantallaActual()) return;
      buscarClientes(evento.target.value.trim());
    }, ESPERA_BUSQUEDA_MS);
  });
  $('#cliente-resultados').addEventListener('click', (evento) => {
    const boton = evento.target.closest('[data-cliente]');
    if (!boton) return;
    estado.cliente = estado.clientesEncontrados.find((c) => c.id === Number(boton.dataset.cliente)) ?? null;
    estado.clientesEncontrados = [];
    estado.consultaCliente = '';
    $('#cliente-buscar').value = '';
    pintarClientes();
    pintarCliente();
  });
  $('#cliente-elegido').addEventListener('click', (evento) => {
    if (!evento.target.closest('#quitar-cliente')) return;
    estado.cliente = null;
    pintarCliente();
    $('#cliente-buscar').focus();
  });
  $('#medio-pago').addEventListener('change', (evento) => {
    estado.medioPago = evento.target.value;
    actualizarPago();
  });
  $('#recibido').addEventListener('input', (evento) => {
    estado.recibido = evento.target.value;
    actualizarPago();
  });
  $('#referencia').addEventListener('input', (evento) => {
    estado.referencia = evento.target.value.trim();
  });
}

function cuerpoVenta() {
  const cuerpo = {
    items: estado.carrito.map((linea) => ({
      productoId: linea.productoId,
      cantidad: linea.cantidad,
      ...(linea.descuentoId ? { descuentoId: linea.descuentoId } : {}),
    })),
    medioPago: estado.medioPago,
  };
  if (estado.descuentoVentaId) cuerpo.descuentoVentaId = estado.descuentoVentaId;
  if (estado.cliente) cuerpo.clienteId = estado.cliente.id;
  if (estado.medioPago === 'efectivo') cuerpo.recibido = Number(estado.recibido);
  else if (estado.referencia) cuerpo.referencia = estado.referencia;
  return cuerpo;
}

const avisoVenta = (html) => {
  $('#aviso-venta').innerHTML = html;
};

async function cobrar() {
  if (estado.cobrando || estado.carrito.length === 0) return;
  if (
    estado.medioPago === 'efectivo' &&
    (estado.recibido === '' || Number(estado.recibido) < ventaActual().total)
  ) {
    avisoVenta('<p class="mensaje mensaje-error" role="alert">El valor recibido no cubre el total de la venta.</p>');
    $('#recibido').focus();
    return;
  }
  const vista = estado;
  vista.cobrando = true;
  const boton = $('#cobrar');
  boton.disabled = true;
  boton.textContent = 'Cobrando…';
  avisoVenta('');
  try {
    const { data: venta } = await api('/ventas', { metodo: 'POST', cuerpo: cuerpoVenta() });
    if (vista !== estado || !esPantallaActual()) return;
    vista.ultimaVenta = venta;
    vista.carrito = [];
    vista.descuentoVentaId = null;
    vista.cliente = null;
    vista.recibido = '';
    vista.referencia = '';
    vista.medioPago = 'efectivo';
    $('#recibido').value = '';
    $('#referencia').value = '';
    $('#medio-pago').value = 'efectivo';
    pintarCarrito();
    pintarCliente();
    const cambio =
      typeof venta.cambio === 'number' && venta.cambio > 0
        ? ` Cambio: ${esc(pesos.format(venta.cambio))}.`
        : '';
    avisoVenta(
      `<div class="mensaje mensaje-exito" role="status"><p>Venta ${esc(venta.numero)} registrada. Total: ${esc(pesos.format(venta.total))}.${cambio}</p><button type="button" class="btn btn-pequeno btn-secundario" id="imprimir-tirilla">Imprimir tirilla</button></div>`,
    );
    $('#imprimir-tirilla').focus();
    cargarProductos();
  } catch (error) {
    if (vista !== estado || !esPantallaActual() || error.codigo === 'NO_AUTENTICADO') return;
    const detalles =
      Array.isArray(error.detalles) && error.detalles.length > 0
        ? `<ul>${error.detalles.map((d) => `<li>${esc(d.mensaje ?? '')}</li>`).join('')}</ul>`
        : '';
        avisoVenta(`<div class="mensaje mensaje-error" role="alert"><div><p>${esc(mensajeDe(error))}</p>${detalles}</div></div>`);
    if (error.codigo === 'STOCK_INSUFICIENTE') cargarProductos();
  } finally {
    vista.cobrando = false;
    if (vista === estado && esPantallaActual()) {
      const actual = $('#cobrar');
      if (actual) {
        actual.disabled = false;
        actual.textContent = 'Cobrar';
      }
    }
  }
}

function activarCobro() {
  $('#cobrar').addEventListener('click', cobrar);
    const panel = $('.pos-carrito');
  const barra = $('#carrito-barra');
  const alternarCarrito = (abrir) => {
    panel.classList.toggle('abierto', abrir);
    barra.setAttribute('aria-expanded', String(abrir));
  };
  barra.addEventListener('click', () => alternarCarrito(!panel.classList.contains('abierto')))
  const cerrarConEsc = (evento) => {
    if (!panel.isConnected) {
      document.removeEventListener('keydown', cerrarConEsc);
      return;
    }
    if (evento.key === 'Escape' && panel.classList.contains('abierto')) {
      alternarCarrito(false);
      barra.focus();
    }
  };
  document.addEventListener('keydown', cerrarConEsc);
  $('#aviso-venta').addEventListener('click', (evento) => {
    if (evento.target.closest('#imprimir-tirilla') && estado.ultimaVenta) {
      imprimirTirilla(estado.ultimaVenta);
    }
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
      cargarProductos();
    }, ESPERA_BUSQUEDA_MS);
  });

  $('#filtro-categoria').addEventListener('change', (evento) => {
    estado.categoriaId = evento.target.value;
    estado.pagina = 1;
    cargarProductos();
  });
}

export function mostrarPos(contenedor, usuario) {
  raiz = contenedor;
  estado = {
    usuario,
    buscar: '',
    categoriaId: '',
    pagina: 1,
    peticion: 0,
    productos: [],
    carrito: [],
    descuentos: [],
    descuentoVentaId: null,
    cliente: null,
    clientesEncontrados: [],
    consultaCliente: '',
    peticionClientes: 0,
    medioPago: 'efectivo',
    recibido: '',
    referencia: '',
    cobrando: false,
    ultimaVenta: null,
    meta: { total: 0, pagina: 1, limite: PRODUCTOS_POR_PAGINA, totalPaginas: 0 },
  };
  raiz.innerHTML = plantilla(usuario);
  activarCascaron(raiz);
  activarFiltros();
  activarCarrito();
  activarDescuentos();
  activarPago();
  activarCobro();
  pintarCarrito();
  activarPaginacion($('#paginacion'), (numero) => {
    estado.pagina = numero;
    cargarProductos();
  });
  $('#listado').innerHTML = '<p class="texto-suave">Cargando productos…</p>';
  cargarProductos();
  cargarCategorias();
    cargarDescuentos();
}