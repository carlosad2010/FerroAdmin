import { api, ErrorApi } from './api.js';
import { cascaronHtml, activarCascaron } from './componentes/cascaron.js'; // T33
import { esc, icono, precio as precioCOP } from './componentes/formato.js';
import { abrirModal, campo, marcar } from './componentes/modal.js';
import { tablaHtml, paginacionHtml, activarPaginacion } from './componentes/tabla.js';



// Vista de inventario (T04): tabla, búsqueda en tiempo real, filtro por categoría,
// paginación y formularios de crear, editar, ajustar stock y eliminar.
// Usa los endpoints del CONTRATO_API.md §5.4 y §5.5 y las clases de GUIA_VISUAL.md §5 y §7.

const ESPERA_BUSQUEDA_MS = 300; // debounce de la búsqueda (§1.2)
const PRODUCTOS_POR_PAGINA = 10;
const STOCK_BAJO = 5; // con este stock o menos, la insignia es "Stock bajo"


// Estados de stock que acepta GET /api/productos?estado= (T32). El panel "Stock bajo" del
// Dashboard (T46) abre #/inventario?estado=bajo; cualquier otro valor se ignora.
const ESTADOS_STOCK = ['disponible', 'bajo', 'agotado'];

// Estado de la vista. Se reinicia cada vez que se entra a #/inventario.
let raiz;
let estado;

const $ = (selector) => raiz.querySelector(selector);

const mensajeDe = (error) =>
  error instanceof ErrorApi ? error.message : 'Ocurrió un error inesperado.';

// ---------- Plantilla ----------

// T33: el menú y la barra superior salen del cascarón común (componentes/cascaron.js).
const plantilla = (usuario, verProductos) =>
  cascaronHtml({
    usuario,
    rutaActual: verProductos ? '/productos' : '/inventario',
    buscador: { etiqueta: 'Buscar producto', placeholder: 'Buscar producto', maxlength: 100 },
    contenido: `
  <div class="cabecera-pagina">
    <h1>${verProductos ? 'Productos' : 'Inventario'}</h1>
    <p>${verProductos ? 'Catálogo visual de productos' : 'Catálogo y existencias'}</p>
  </div>

  <section class="tarjeta seccion" aria-labelledby="t-inventario">
    <div class="seccion-cabecera">
      <h2 id="t-inventario">${verProductos ? 'Catálogo de productos' : 'Productos'}</h2>
      <button class="btn btn-acento btn-pequeno" type="button" id="btn-nuevo">${icono('i-mas', 'icono-sm')}Nuevo producto</button>
    </div>


    <div class="herramientas">
      <div class="campo">
        <label for="filtro-categoria">Categoría</label>
        <select id="filtro-categoria"><option value="">Todas las categorías</option></select>
      </div>
      <div class="campo">
        <label for="filtro-estado">Estado del stock</label>
        <select id="filtro-estado">
          <option value="">Todos los estados</option>
          <option value="disponible">Disponibles</option>
          <option value="bajo">Stock bajo</option>
          <option value="agotado">Agotados</option>
        </select>
      </div>
    </div>

    <div id="aviso" aria-live="polite"></div>
    <div id="listado"></div>

    <div id="paginacion"></div>
  </section>
`,
  });

// ---------- Listado ----------

function insignia(stock) {
  if (stock === 0) return '<span class="insignia insignia-agotado">Agotado</span>';
  if (stock <= STOCK_BAJO) return '<span class="insignia insignia-bajo">Stock bajo</span>';
  return '<span class="insignia insignia-ok">Disponible</span>';
}

// Las columnas de la tabla. Cada una dice cómo pintar su celda (ver componentes/tabla.js).
const COLUMNAS = [
  { titulo: 'Producto', celda: (p) => esc(p.nombre) },
  { titulo: 'Categoría', celda: (p) => (p.categoria ? esc(p.categoria.nombre) : 'Sin categoría') },
  { titulo: 'Precio', clase: 'numero', celda: (p) => esc(precioCOP(p.precio)) },
  { titulo: 'Stock', clase: 'numero', celda: (p) => p.stock },
  { titulo: 'Estado', celda: (p) => insignia(p.stock) },
  {
    titulo: 'Acciones',
    sinTitulo: true,
    clase: 'acciones',
    // T44: cada botón sale solo si el rol puede usarlo (el servidor lo vuelve a comprobar).
    celda: (p) => [
      puede('stock:ajustar')
        ? `<button class="btn-icono" type="button" data-accion="stock" data-id="${p.id}" aria-label="Ajustar stock de ${esc(p.nombre)}">${icono('i-intercambio')}</button>`
        : '',
      puede('productos:editar')
        ? `<button class="btn-icono" type="button" data-accion="editar" data-id="${p.id}" aria-label="Editar ${esc(p.nombre)}">${icono('i-editar')}</button>`
        : '',
      puede('productos:eliminar')
        ? `<button class="btn-icono" type="button" data-accion="eliminar" data-id="${p.id}" aria-label="Eliminar ${esc(p.nombre)}">${icono('i-eliminar')}</button>`
        : '',
    ].join(''),
  },
];

// T44: permisos del usuario de la sesión (GET /api/auth/me).
const puede = (permiso) => Array.isArray(estado?.usuario?.permisos) && estado.usuario.permisos.includes(permiso);

// Tarifas de IVA del contrato (§5.5). Por defecto, 19 %.
const TARIFAS_IVA = [19, 5, 0];
const urlDeImagen = (valor) => {
  if (typeof valor !== 'string' || valor.length > 2048) return '';
  if (/^\/productos\/[a-zA-Z0-9 ._-]+\.(png|webp)$/i.test(valor)) return valor;
  try {
    const url = new URL(valor);
    return ['http:', 'https:'].includes(url.protocol) ? url.href : '';
  } catch {
    return '';
  }
};

const tarjetaProducto = (p) => {
  const imagen = urlDeImagen(p.imagenUrl);
  return `
    <article class="producto-tarjeta">
      <div class="producto-imagen">
        ${imagen
          ? `<img src="${esc(imagen)}" alt="${esc(p.nombre)}" loading="lazy" data-imagen />`
          : '<span class="producto-imagen-vacia">Sin imagen</span>'}
      </div>
      <div class="producto-detalle">
        <p class="producto-categoria">${p.categoria ? esc(p.categoria.nombre) : 'Sin categoría'}</p>
        <h3>${esc(p.nombre)}</h3>
        <div class="producto-resumen">
          <strong>${esc(precioCOP(p.precio))}</strong>
          <span>${p.stock} ${p.stock === 1 ? 'unidad' : 'unidades'}</span>
        </div>
        ${insignia(p.stock)}
      </div>
    </article>
  `;
};

function pintarListado() {
  const { productos, meta, buscar, categoriaId, estadoStock } = estado;
  const listado = $('#listado');

  const vacio =
    buscar !== '' || categoriaId !== '' || estadoStock !== ''
      ? 'Ningún producto coincide con la búsqueda o los filtros.'
      : 'Todavía no hay productos. Crea el primero con «Nuevo producto».';

  if (estado.verProductos) {
    // El catálogo visual (tarjetas con imagen) no es una tabla: sigue como estaba.
    listado.innerHTML = productos.length === 0
      ? `<p class="mensaje">${vacio}</p>`
      : `<div class="productos-cuadricula">${productos.map(tarjetaProducto).join('')}</div>`;
  } else {
    listado.innerHTML = tablaHtml({ titulo: 'Productos del inventario', columnas: COLUMNAS, filas: productos, vacio });
  }

  $('#paginacion').innerHTML = paginacionHtml(meta, 'productos');
}

function avisar(texto, tipo = 'exito') {
  const aviso = $('#aviso');
  if (!texto) {
    aviso.innerHTML = '';
    return;
  }
  const rol = tipo === 'error' ? 'alert' : 'status';
  aviso.innerHTML = `<p class="mensaje mensaje-${tipo}" role="${rol}">${esc(texto)}</p>`;
}

// Pide la página actual con los filtros actuales. Si llega una respuesta
// de una petición anterior (el usuario siguió escribiendo), se descarta.
async function cargarProductos() {
  const vista = estado;
  const turno = ++vista.peticion;

  const parametros = new URLSearchParams({
    pagina: vista.pagina,
    limite: PRODUCTOS_POR_PAGINA,
  });
  if (vista.buscar) parametros.set('buscar', vista.buscar);
  if (vista.categoriaId) parametros.set('categoriaId', vista.categoriaId);
  if (vista.estadoStock) parametros.set('estado', vista.estadoStock);
  try {
    const { data, meta } = await api(`/productos?${parametros}`);
    if (vista !== estado || turno !== vista.peticion) return;

    // Si se eliminó el último producto de una página, se retrocede una.
    if (data.length === 0 && meta.total > 0 && vista.pagina > 1) {
      vista.pagina = Math.max(meta.totalPaginas, 1);
      await cargarProductos();
      return;
    }

    vista.productos = data;
    vista.meta = meta;
    pintarListado();
  } catch (error) {
    if (vista !== estado || turno !== vista.peticion) return;
    if (error.codigo !== 'NO_AUTENTICADO') avisar(mensajeDe(error), 'error');
  }
}

async function cargarCategorias() {
  const vista = estado;
  try {
    const { data } = await api('/categorias');
    if (vista !== estado) return;
    vista.categorias = data;
    $('#filtro-categoria').insertAdjacentHTML('beforeend', opcionesCategoria());
  } catch (error) {
    if (vista !== estado) return;
    if (error.codigo !== 'NO_AUTENTICADO') avisar(mensajeDe(error), 'error');
  }
}

const opcionesCategoria = (seleccionada) =>
  estado.categorias
    .map((c) => `<option value="${c.id}"${c.id === seleccionada ? ' selected' : ''}>${esc(c.nombre)}</option>`)
    .join('');

// ---------- Modal de esta vista ----------

// Qué hace inventario.js cuando un modal termina bien: mostrar el aviso y recargar la tabla.
const alExito = async (texto) => {
  avisar(texto);
  await cargarProductos();
};

// El modal compartido no sabe nada de productos. Este adaptador le entrega lo propio de
// esta pantalla: dónde insertarse, a quién devolver el foco y qué hacer al terminar bien.
const abrirModalInventario = (opciones) =>
  abrirModal({
    contenedor: raiz,
    focoAlCerrar: () => $('#btn-nuevo'),
    alExito,
    ...opciones,
  });

// ---------- Formularios ----------

// Lee y valida los campos del producto (§5.2). Devuelve null si hay errores.
function leerProducto(form) {
  const nombre = form.querySelector('#nombre').value.trim();
  const categoria = form.querySelector('#categoriaId').value;
  const precio = form.querySelector('#precio').value.trim().replace(',', '.');
  const stock = form.querySelector('#stock').value.trim();
  const tarifaIva = Number(form.querySelector('#tarifaIva').value);
  const proveedor = form.querySelector('#proveedorId').value;

  const validos = [
    marcar(form, 'nombre',
      nombre === '' ? 'El nombre es obligatorio.'
        : nombre.length < 2 || nombre.length > 120 ? 'Debe tener entre 2 y 120 caracteres.' : ''),
    marcar(form, 'categoriaId', categoria === '' ? 'Selecciona una categoría.' : ''),
    marcar(form, 'precio',
      precio === '' ? 'El precio es obligatorio.'
        : !/^\d+(\.\d{1,2})?$/.test(precio) ? 'Escribe un número mayor o igual a 0, con máximo 2 decimales.' : ''),
    marcar(form, 'stock',
      stock === '' ? 'El stock es obligatorio.'
        : !/^\d+$/.test(stock) ? 'Escribe un número entero mayor o igual a 0.' : ''),
    marcar(form, 'tarifaIva', TARIFAS_IVA.includes(tarifaIva) ? '' : 'Selecciona una tarifa de IVA.'),
  ];

  if (validos.includes(false)) return null;
  return {
    nombre,
    categoriaId: Number(categoria),
    precio: Number(precio),
    stock: Number(stock),
    tarifaIva,
    proveedorId: proveedor === '' ? null : Number(proveedor),
  };
}

// T44: proveedores activos para el selector. Se piden una sola vez por visita a
// la pantalla; si fallan, el formulario sigue funcionando sin proveedor.
async function cargarProveedores() {
  if (estado.proveedores) return estado.proveedores;
  if (!puede('proveedores:ver')) return [];
  const vista = estado;
  try {
    const { data } = await api('/proveedores?activo=true&limite=100');
    vista.proveedores = data.map((p) => ({ id: p.id, nombre: p.nombre }));
  } catch {
    return [];
  }
  return vista.proveedores;
}

// Opciones del selector de proveedor. Si el producto tiene un proveedor que ya
// no está activo, se muestra igual (para no perderlo al guardar sin tocarlo).
const opcionesProveedor = (proveedores, actual) => {
  const lista = [...proveedores];
  if (actual && !lista.some((p) => p.id === actual.id)) lista.unshift({ ...actual, inactivo: true });
  return [
    '<option value="">Sin proveedor</option>',
    ...lista.map(
      (p) =>
        `<option value="${p.id}"${p.id === actual?.id ? ' selected' : ''}>${esc(p.nombre)}${p.inactivo ? ' (inactivo)' : ''}</option>`
    ),
  ].join('');
};

const opcionesIva = (actual = 19) =>
  TARIFAS_IVA.map((t) => `<option value="${t}"${t === actual ? ' selected' : ''}>${t} %${t === 0 ? ' (exento)' : ''}</option>`).join('');

// Revisa la URL y el archivo de imagen. Devuelve false si hay errores.
function validarImagen(form, url, archivo) {
  const urlValida = url === '' || (() => {
    try {
      return ['http:', 'https:'].includes(new URL(url).protocol);
    } catch {
      return false;
    }
  })();
  const validos = [
    marcar(form, 'imagenUrl',
      url.length > 2048 ? 'La URL no puede superar 2048 caracteres.'
        : !urlValida ? 'Escribe una URL absoluta que comience con http o https.' : ''),
    marcar(form, 'imagen',
      archivo && !['image/jpeg', 'image/png', 'image/webp'].includes(archivo.type)
        ? 'Selecciona una imagen JPEG, PNG o WebP.'
        : archivo && archivo.size > 4 * 1024 * 1024
          ? 'La imagen no puede superar 4 MB.'
          : ''),
  ];
  if (validos.includes(false)) return false;
  if (archivo && url) {
    marcar(form, 'imagenUrl', 'Elige una URL o un archivo, no ambos.');
    marcar(form, 'imagen', 'Elige una URL o un archivo, no ambos.');
    return false;
  }
  return true;
}

// Con archivo, el producto va como multipart/form-data (§11.2); si no, como JSON.
function cuerpoConArchivo(datos, archivo) {
  const cuerpo = new FormData();
  for (const [nombre, valor] of Object.entries(datos)) {
    // En multipart, "" quita el proveedor (el backend lo lee como null).
    cuerpo.append(nombre, valor === null ? '' : valor);
  }
  cuerpo.append('imagen', archivo);
  return cuerpo;
}

async function abrirFormularioProducto(producto) {
  const editando = Boolean(producto);
  // T44: sin productos:precio (el empleado) el precio y el IVA de un producto
  // existente no se pueden cambiar: se muestran bloqueados y se envían igual.
  const precioBloqueado = editando && !puede('productos:precio');
  const imagenActual = editando ? urlDeImagen(producto.imagenUrl) : '';
  const proveedores = await cargarProveedores();
  let urlTemporal;

  const bloqueo = precioBloqueado ? ' disabled' : '';
  const ayuda = precioBloqueado ? ' ayuda-precio' : '';

  const form = abrirModalInventario({
    titulo: editando ? 'Editar producto' : 'Nuevo producto',
    campoConflicto: 'nombre', // un 409 por nombre repetido se muestra bajo el campo Nombre
    textoAccion: editando ? 'Guardar cambios' : 'Crear producto',
    cuerpo:
      campo('nombre', 'Nombre',
        `<input type="text" id="nombre" name="nombre" maxlength="120" autocomplete="off" aria-describedby="error-nombre" value="${editando ? esc(producto.nombre) : ''}" />`) +
      campo('categoriaId', 'Categoría',
        `<select id="categoriaId" name="categoriaId" aria-describedby="error-categoriaId">
           <option value="">Selecciona una categoría</option>
           ${opcionesCategoria(producto?.categoria?.id)}
         </select>`) +
      campo('precio', 'Precio (sin IVA)',
        `<input type="text" id="precio" name="precio" inputmode="decimal" autocomplete="off" aria-describedby="error-precio${ayuda}" value="${editando ? producto.precio : ''}"${bloqueo} />`) +
      campo('tarifaIva', 'Tarifa de IVA',
        `<select id="tarifaIva" name="tarifaIva" aria-describedby="error-tarifaIva${ayuda}"${bloqueo}>${opcionesIva(producto?.tarifaIva ?? 19)}</select>`) +
      (precioBloqueado
        ? '<p class="texto-suave" id="ayuda-precio">Solo un administrador puede cambiar el precio o la tarifa de IVA.</p>'
        : '') +
      campo('stock', editando ? 'Stock' : 'Stock inicial',
        `<input type="text" id="stock" name="stock" inputmode="numeric" autocomplete="off" aria-describedby="error-stock" value="${editando ? producto.stock : ''}" />`) +
      campo('proveedorId', 'Proveedor habitual (opcional)',
        `<select id="proveedorId" name="proveedorId" aria-describedby="error-proveedorId">${opcionesProveedor(proveedores, producto?.proveedor)}</select>`) +
      (imagenActual
        ? `<div class="producto-vista-previa" id="imagen-actual"><img src="${esc(imagenActual)}" alt="Imagen actual de ${esc(producto.nombre)}" /></div>
           <label class="opcion-filtro"><input type="checkbox" id="quitarImagen" /> Quitar la imagen actual</label>`
        : '') +
      campo('imagenUrl', editando && imagenActual ? 'Cambiar por una URL de imagen (opcional)' : 'URL de imagen (opcional)',
        '<input type="url" id="imagenUrl" name="imagenUrl" maxlength="2048" placeholder="https://ejemplo.com/imagen.jpg" autocomplete="url" aria-describedby="error-imagenUrl" />') +
      campo('imagen', 'O selecciona una imagen de tu PC (JPEG, PNG o WebP; máximo 4 MB)',
        '<input type="file" id="imagen" name="imagen" accept="image/jpeg,image/png,image/webp" aria-describedby="error-imagen" />') +
      '<div class="producto-vista-previa" id="vista-previa-imagen" hidden><img alt="Vista previa de la imagen nueva" /></div>',
    alConfirmar: async (form) => {
      const datos = leerProducto(form);
      if (!datos) return '';

      const url = form.querySelector('#imagenUrl').value.trim();
      const archivo = form.querySelector('#imagen').files[0];
      const quitar = form.querySelector('#quitarImagen')?.checked ?? false;
      if (!validarImagen(form, url, archivo)) return '';

      if (editando) {
        // Un proveedor sin cambios no se envía: así se conserva aunque ya esté inactivo.
        if (datos.proveedorId === (producto.proveedor?.id ?? null)) delete datos.proveedorId;
        if (url) datos.imagenUrl = url;
        else if (quitar && !archivo) datos.imagenUrl = null; // §5.5: null quita la imagen

        const cuerpo = archivo ? cuerpoConArchivo(datos, archivo) : datos;
        await api(`/productos/${producto.id}`, { metodo: 'PUT', cuerpo });
        return 'Producto actualizado correctamente.';
      }

      if (datos.proveedorId === null) delete datos.proveedorId; // opcional al crear
      if (archivo) {
        await api('/productos', { metodo: 'POST', cuerpo: cuerpoConArchivo(datos, archivo) });
        return 'Producto creado correctamente.';
      }
      if (url) datos.imagenUrl = url;
      await api('/productos', { metodo: 'POST', cuerpo: datos });
      return 'Producto creado correctamente.';
    },
    alCerrar: () => {
      if (urlTemporal) URL.revokeObjectURL(urlTemporal);
    },
  });

  // Vista previa de la imagen nueva (URL o archivo; elegir uno borra el otro).
  const campoUrl = form.querySelector('#imagenUrl');
  const campoArchivo = form.querySelector('#imagen');
  const casillaQuitar = form.querySelector('#quitarImagen');
  const contenedorPrevia = form.querySelector('#vista-previa-imagen');
  const imagenPrevia = contenedorPrevia.querySelector('img');
  const actualizarPrevia = (url) => {
    contenedorPrevia.hidden = !url;
    if (url) imagenPrevia.src = url;
    else imagenPrevia.removeAttribute('src');
    // Con una imagen nueva elegida, "quitar la actual" no aplica: se reemplaza.
    if (casillaQuitar) {
      casillaQuitar.disabled = Boolean(url);
      if (url) casillaQuitar.checked = false;
    }
  };

  campoUrl.addEventListener('input', () => {
    if (campoUrl.value) {
      campoArchivo.value = '';
      if (urlTemporal) URL.revokeObjectURL(urlTemporal);
      urlTemporal = null;
    }
    actualizarPrevia(urlDeImagen(campoUrl.value.trim()));
  });
  campoArchivo.addEventListener('change', () => {
    const archivo = campoArchivo.files[0];
    campoUrl.value = '';
    if (urlTemporal) URL.revokeObjectURL(urlTemporal);
    urlTemporal = archivo ? URL.createObjectURL(archivo) : null;
    actualizarPrevia(urlTemporal);
  });
}

function abrirAjusteStock(producto) {
  abrirModalInventario({
    titulo: `Ajustar stock de ${esc(producto.nombre)}`,
    textoAccion: 'Registrar',
    cuerpo:
      `<p class="texto-suave">Stock actual: <strong>${producto.stock}</strong>. Escribe un número positivo para una entrada o negativo para una salida.</p>` +
      campo('cantidad', 'Cantidad',
        `<input type="text" id="cantidad" name="cantidad" inputmode="text" autocomplete="off" placeholder="Ej.: 10 o -3" aria-describedby="error-cantidad" />`),
    alConfirmar: async (form) => {
      const cantidad = form.querySelector('#cantidad').value.trim();
      const valido = marcar(form, 'cantidad',
        cantidad === '' ? 'La cantidad es obligatoria.'
          : !/^[+-]?\d+$/.test(cantidad) || Number(cantidad) === 0 ? 'Escribe un número entero distinto de 0.' : '');
      if (!valido) return '';

      const { data } = await api(`/productos/${producto.id}/stock`, {
        metodo: 'PATCH',
        cuerpo: { cantidad: Number(cantidad) },
      });
      return `Stock actualizado: ${data.nombre} ahora tiene ${data.stock}.`;
    },
  });
}

function abrirConfirmacionEliminar(producto) {
  abrirModalInventario({
    titulo: 'Eliminar producto',
    textoAccion: 'Eliminar',
    claseAccion: 'btn-peligro',
    cuerpo: `<p>¿Seguro que quieres eliminar <strong>${esc(producto.nombre)}</strong>? Esta acción no se puede deshacer.</p>`,
    alConfirmar: async () => {
      await api(`/productos/${producto.id}`, { metodo: 'DELETE' });
      return 'Producto eliminado correctamente.';
    },
  });
}

// ---------- Entrada ----------

export function mostrarInventario(contenedor, usuario, verProductos = false, estadoStock = '') {
  raiz = contenedor;
  estado = {
    usuario, // T44: sus permisos deciden qué campos y botones se muestran
    proveedores: null, // T44: se cargan la primera vez que se abre el formulario
    buscar: '',
    verProductos,
    categoriaId: '',
    estadoStock: ESTADOS_STOCK.includes(estadoStock) ? estadoStock : '', // T46: viene del Dashboard 
    pagina: 1,
    peticion: 0,
    categorias: [],
    productos: [],
    meta: { total: 0, pagina: 1, limite: PRODUCTOS_POR_PAGINA, totalPaginas: 0 },
  };
  raiz.innerHTML = plantilla(usuario, verProductos);

  activarCascaron(raiz); // T33: cerrar sesión y menú de la cuenta
  $('#btn-nuevo').addEventListener('click', () => abrirFormularioProducto(null));

  // Búsqueda en tiempo real: se espera a que el usuario deje de escribir.
  let temporizador;
  $('#buscar').addEventListener('input', (evento) => {
    clearTimeout(temporizador);
    const vista = estado;
    temporizador = setTimeout(() => {
      if (vista !== estado) return;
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

  // T46: el selector refleja el filtro que llega desde el Dashboard y también lo cambia.
  $('#filtro-estado').value = estado.estadoStock;
  $('#filtro-estado').addEventListener('change', (evento) => {
    estado.estadoStock = evento.target.value;
    estado.pagina = 1;
    cargarProductos();
  });

  // El contenedor #paginacion no se repinta (solo su contenido), así que se escucha una vez.
  activarPaginacion($('#paginacion'), (numero) => {
    estado.pagina = numero;
    cargarProductos();
  });

  // Un solo listener para los botones de todas las filas.
  $('#listado').addEventListener('click', (evento) => {
    const boton = evento.target.closest('button[data-accion]');
    if (!boton) return;
    const producto = estado.productos.find((p) => p.id === Number(boton.dataset.id));
    if (!producto) return;

    if (boton.dataset.accion === 'editar') abrirFormularioProducto(producto);
    else if (boton.dataset.accion === 'stock') abrirAjusteStock(producto);
    else abrirConfirmacionEliminar(producto);
  });
  $('#listado').addEventListener('error', (evento) => {
    const imagen = evento.target.closest('img[data-imagen]');
    if (!imagen) return;
    const reemplazo = document.createElement('span');
    reemplazo.className = 'producto-imagen-vacia';
    reemplazo.textContent = 'Imagen no disponible';
    imagen.replaceWith(reemplazo);
  }, true);

  pintarListado();
  cargarCategorias();
  cargarProductos();
}
