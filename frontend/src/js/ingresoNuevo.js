// T66 (C): Inventario → Ingresos → Nuevo ingreso. Se elige un pedido enviado o recibido parcial
// y se registra lo que realmente llegó (§5.13).
import { api, ErrorApi } from './api.js';
import { cascaronHtml, activarCascaron } from './componentes/cascaron.js';
import { esc } from './componentes/formato.js';
import { tablaHtml } from './componentes/tabla.js';

let raiz;
let estado;
const $ = (selector) => raiz.querySelector(selector);

const mensajeDe = (error) =>
  error instanceof ErrorApi ? error.message : 'Ocurrió un error inesperado.';

const esPantallaActual = () => location.hash.split('?')[0] === '#/inventario/ingresos/nuevo';

const entero = (numero) => new Intl.NumberFormat('es-CO').format(numero);

const mostrarError = (texto) => {
  $('#mensaje').innerHTML = `<p class="mensaje mensaje-error">${esc(texto)}</p>`;
};

const COLUMNAS = [
  { titulo: 'Producto', celda: (linea) => `<strong>${esc(linea.nombre)}</strong>` },
  { titulo: 'Pedido', celda: (linea) => entero(linea.cantidad) },
  { titulo: 'Recibido antes', celda: (linea) => entero(linea.cantidadRecibida) },
  { titulo: 'Pendiente', celda: (linea) => entero(linea.pendiente) },
  {
    titulo: 'Recibo ahora',
    celda: (linea) => `<input type="number" class="entrada-recibida" inputmode="numeric"
      min="0" max="${linea.pendiente}" step="1" value="0"
      data-producto="${linea.productoId}" data-max="${linea.pendiente}"
      aria-label="Cantidad recibida de ${esc(linea.nombre)}"${linea.pendiente === 0 ? ' disabled' : ''} />`,
  },
];

const plantilla = (usuario) =>
  cascaronHtml({
    usuario,
    rutaActual: '/inventario/ingresos',
    contenido: `
      <div class="cabecera-pagina">
        <h1>Nuevo ingreso</h1>
        <p>Registra lo que realmente llegó de un pedido enviado</p>
      </div>

      <section class="tarjeta seccion" aria-labelledby="t-nuevo">
        <div class="seccion-cabecera">
          <h2 id="t-nuevo">Datos del ingreso</h2>
          <a class="btn" href="#/inventario/ingresos">Volver a ingresos</a>
        </div>
        <div id="mensaje" role="alert"></div>
        <div class="herramientas">
          <div class="campo">
            <label for="ing-pedido">Pedido</label>
            <select id="ing-pedido"><option value="">Cargando pedidos…</option></select>
          </div>
        </div>
        <div id="detalle"></div>
      </section>
    `,
  });

const detalleHtml = (pedido) => `
  <p class="texto-suave">Proveedor: <strong>${esc(pedido.proveedor?.nombre ?? '')}</strong></p>
  ${tablaHtml({
    titulo: 'Productos del pedido',
    columnas: COLUMNAS,
    filas: pedido.lineas,
    vacio: 'Este pedido no tiene productos.',
  })}
  <div class="herramientas">
    <div class="campo">
      <label for="ing-remision">Remisión o factura del proveedor (opcional)</label>
      <input id="ing-remision" type="text" maxlength="60" />
    </div>
    <div class="campo">
      <label for="ing-observaciones">Observaciones (opcional)</label>
      <textarea id="ing-observaciones" maxlength="500" rows="3"></textarea>
    </div>
  </div>
  <div class="seccion-cabecera">
    <button type="button" class="btn" id="btn-todo">Recibir todo lo pendiente</button>
    <button type="button" class="btn btn-acento" id="btn-guardar">Registrar ingreso</button>
  </div>
`;

async function cargarPedidosPorRecibir() {
  const vista = estado;
  try {
    const [enviados, parciales] = await Promise.all([
      api('/pedidos?estado=enviado&limite=50'),
      api('/pedidos?estado=recibido_parcial&limite=50'),
    ]);
    if (vista !== estado || !esPantallaActual()) return;
    const pedidos = [...enviados.data, ...parciales.data].sort((a, b) => b.id - a.id);
    $('#ing-pedido').innerHTML = pedidos.length
      ? '<option value="">Elige un pedido…</option>' +
        pedidos
          .map(
            (pedido) =>
              `<option value="${pedido.id}">${esc(pedido.numero)} · ${esc(pedido.proveedor?.nombre ?? '')} (${
                pedido.estado === 'recibido_parcial' ? 'recibido parcial' : 'enviado'
              })</option>`,
          )
          .join('')
      : '<option value="">No hay pedidos por recibir</option>';
    if (!pedidos.length) {
      $('#mensaje').innerHTML =
        '<p class="mensaje">No hay pedidos enviados o recibidos parcialmente. Envía un pedido primero.</p>';
      return;
    }
    if (vista.pedidoInicial) {
      if (pedidos.some((pedido) => String(pedido.id) === vista.pedidoInicial)) {
        $('#ing-pedido').value = vista.pedidoInicial;
        await elegirPedido(vista.pedidoInicial);
      } else {
        mostrarError('Ese pedido no está disponible para recibir mercancía.');
      }
    }
  } catch (error) {
    if (vista !== estado || !esPantallaActual()) return;
    $('#ing-pedido').innerHTML = '<option value="">No se pudieron cargar los pedidos</option>';
    if (error.codigo !== 'NO_AUTENTICADO') mostrarError(mensajeDe(error));
  }
}

async function elegirPedido(id) {
  const vista = estado;
  const turno = ++vista.peticion;
  $('#mensaje').innerHTML = '';
  vista.pedido = null;
  if (!id) {
    $('#detalle').innerHTML = '';
    return;
  }
  $('#detalle').innerHTML = '<p class="texto-suave">Cargando pedido…</p>';
  try {
    const { data } = await api(`/pedidos/${id}`);
    if (vista !== estado || !esPantallaActual() || turno !== vista.peticion) return;
    vista.pedido = data;
    $('#detalle').innerHTML = detalleHtml(data);
  } catch (error) {
    if (vista !== estado || !esPantallaActual() || turno !== vista.peticion) return;
    $('#detalle').innerHTML = '';
    if (error.codigo !== 'NO_AUTENTICADO') mostrarError(mensajeDe(error));
  }
}

async function guardar() {
  const vista = estado;
  if (vista.guardando || !vista.pedido) return;
  $('#mensaje').innerHTML = '';

  const lineas = [];
  let hayRecibido = false;
  for (const entrada of raiz.querySelectorAll('.entrada-recibida')) {
    const texto = entrada.value.trim();
    const cantidad = Number(texto);
    const maximo = Number(entrada.dataset.max);
    if (texto === '' || !Number.isInteger(cantidad) || cantidad < 0 || cantidad > maximo) {
      mostrarError('Revisa las cantidades: deben ser números enteros entre 0 y lo pendiente de cada producto.');
      entrada.focus();
      return;
    }
    if (cantidad > 0) hayRecibido = true;
    lineas.push({ productoId: Number(entrada.dataset.producto), cantidadRecibida: cantidad });
  }
  if (!hayRecibido) {
    mostrarError('Escribe la cantidad recibida de al menos un producto.');
    return;
  }

  const cuerpo = { pedidoId: vista.pedido.id, lineas };
  const remision = $('#ing-remision').value.trim();
  const observaciones = $('#ing-observaciones').value.trim();
  if (remision) cuerpo.remision = remision;
  if (observaciones) cuerpo.observaciones = observaciones;

  // Un solo envío a la vez: un doble clic no debe sumar el stock dos veces.
  vista.guardando = true;
  $('#btn-guardar').disabled = true;
  try {
    await api('/ingresos', { metodo: 'POST', cuerpo });
    if (vista !== estado || !esPantallaActual()) return;
    location.hash = '#/inventario/ingresos';
  } catch (error) {
    if (vista !== estado || !esPantallaActual()) return;
    if (error.codigo !== 'NO_AUTENTICADO') mostrarError(mensajeDe(error));
  } finally {
    vista.guardando = false;
    const boton = raiz.querySelector('#btn-guardar');
    if (boton) boton.disabled = false;
  }
}

export function mostrarNuevoIngreso(contenedor, usuario, pedidoInicial = '') {
  raiz = contenedor;
  estado = { usuario, pedidoInicial, pedido: null, peticion: 0, guardando: false };
  raiz.innerHTML = plantilla(usuario);
  activarCascaron(raiz);

  $('#ing-pedido').addEventListener('change', (evento) => elegirPedido(evento.target.value));
  $('#detalle').addEventListener('click', (evento) => {
    const boton = evento.target.closest('button');
    if (!boton) return;
    if (boton.id === 'btn-guardar') guardar();
    else if (boton.id === 'btn-todo') {
      raiz.querySelectorAll('.entrada-recibida').forEach((entrada) => {
        entrada.value = entrada.dataset.max;
      });
    }
  });

  cargarPedidosPorRecibir();
}