// T53: Punto de venta (#/ventas). Pieza A: catálogo de productos para vender (búsqueda y categoría).
import { api, ErrorApi } from './api.js';
import { cascaronHtml, activarCascaron } from './componentes/cascaron.js';
import { esc } from './componentes/formato.js';
import { paginacionHtml, activarPaginacion } from './componentes/tabla.js';
import { calcularVenta } from './calculoVenta.js'; // T53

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
          <span>${producto.stock} unidades</span>
        </div>
        <span class="insignia ${clase}">${esc(texto)}</span>
        <button type="button" class="btn btn-pequeno btn-primario" data-agregar="${producto.id}"${producto.stock <= 0 ? ' disabled' : ''}>Agregar</button>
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
          <h2 id="t-carrito">Carrito</h2>
          <div id="carrito"></div>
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
  if (estado.carrito.length === 0) {
    contenedor.innerHTML = '<p class="texto-suave">Todavía no hay productos en el carrito.</p>';
    return;
  }
  const venta = calcularVenta(estado.carrito);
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
      </li>`,
    )
    .join('');
  contenedor.innerHTML = `
    <ul class="carrito-lista">${filas}</ul>
    <dl class="carrito-totales">
      <div><dt>Subtotal</dt><dd>${esc(pesos.format(venta.subtotal))}</dd></div>
      <div><dt>IVA (estimado)</dt><dd>${esc(pesos.format(venta.iva))}</dd></div>
      <div class="carrito-total"><dt>Total</dt><dd>${esc(pesos.format(venta.total))}</dd></div>
    </dl>`;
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
    meta: { total: 0, pagina: 1, limite: PRODUCTOS_POR_PAGINA, totalPaginas: 0 },
  };
  raiz.innerHTML = plantilla(usuario);
  activarCascaron(raiz);
  activarFiltros();
  activarCarrito();
  pintarCarrito();
  activarPaginacion($('#paginacion'), (numero) => {
    estado.pagina = numero;
    cargarProductos();
  });
  $('#listado').innerHTML = '<p class="texto-suave">Cargando productos…</p>';
  cargarProductos();
  cargarCategorias();
}