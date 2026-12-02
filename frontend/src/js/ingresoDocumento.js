// T66 (D/E): documento de un ingreso de mercancía (#/inventario/ingresos/:id), imprimible en hoja carta,
// con anulación (solo administrador). Es un documento interno, sin validez fiscal (CONTRATO_API.md §5.13).
import { api, ErrorApi } from './api.js';
import { cascaronHtml, activarCascaron } from './componentes/cascaron.js';
import { abrirModal, campo, marcar } from './componentes/modal.js';
import { esc } from './componentes/formato.js';

let raiz;
let estado;
const $ = (selector) => raiz.querySelector(selector);

const mensajeDe = (error) =>
  error instanceof ErrorApi ? error.message : 'Ocurrió un error inesperado.';

const esPantallaActual = (id) => location.hash.split('?')[0] === `#/inventario/ingresos/${id}`;

const entero = (numero) => new Intl.NumberFormat('es-CO').format(numero);
const fechaHora = (iso) =>
  new Date(iso).toLocaleString('es-CO', { timeZone: 'America/Bogota', dateStyle: 'short', timeStyle: 'short' });

const dato = (etiqueta, valor) => `<div><dt>${etiqueta}</dt><dd>${valor}</dd></div>`;

// El mismo HTML sirve para la pantalla y para la hoja impresa.
const documentoHtml = (ingreso) => {
  const lineas = ingreso.lineas ?? [];
  const totalRecibido = lineas.reduce((suma, linea) => suma + linea.cantidadRecibida, 0);
  const filas = lineas
    .map(
      (linea) => `
        <tr>
          <td>${esc(linea.nombre)}</td>
          <td>${entero(linea.cantidadPedida)}</td>
          <td>${entero(linea.pendienteAntes)}</td>
          <td>${entero(linea.cantidadRecibida)}</td>
        </tr>`,
    )
    .join('');

  const bloqueAnulado =
    ingreso.estado === 'anulado' && ingreso.anulacion
      ? `
        <div class="documento-anulado">
          <strong>*** ANULADO ***</strong>
          <div>${esc(fechaHora(ingreso.anulacion.en))}</div>
          <div>Motivo: ${esc(ingreso.anulacion.motivo)}</div>
        </div>`
      : '';

  return `
    <article class="documento-ingreso">
      <header class="documento-cabecera">
        <div>
          <strong>FerroAdmin</strong>
          <div>Documento de ingreso de mercancía</div>
        </div>
        <div class="documento-numero">
          <strong>${esc(ingreso.numero)}</strong>
          <div>${esc(fechaHora(ingreso.creadoEn))}</div>
        </div>
      </header>
      ${bloqueAnulado}
      <dl class="documento-datos">
        ${dato('Pedido', esc(ingreso.pedido?.numero ?? ''))}
        ${dato('Proveedor', esc(ingreso.proveedor?.nombre ?? ''))}
        ${dato('Recibido por', esc(ingreso.recibidoPor?.nombre ?? ''))}
        ${dato('Remisión o factura', esc(ingreso.remision || '—'))}
      </dl>
      <div class="documento-desplazable">
        <table class="documento-tabla">
          <thead>
            <tr>
              <th scope="col">Producto</th>
              <th scope="col">Pedido</th>
              <th scope="col">Pendiente antes</th>
              <th scope="col">Recibido</th>
            </tr>
          </thead>
          <tbody>${filas}</tbody>
          <tfoot>
            <tr><th scope="row">Total recibido</th><td></td><td></td><td>${entero(totalRecibido)}</td></tr>
          </tfoot>
        </table>
      </div>
      ${ingreso.observaciones ? `<p><strong>Observaciones:</strong> ${esc(ingreso.observaciones)}</p>` : ''}
      <p class="documento-pie">Documento interno sin validez fiscal</p>
    </article>`;
};

/** Pone el documento en la página, abre el diálogo de impresión en hoja carta y lo quita al terminar. */
function imprimirIngreso(ingreso) {
  document.getElementById('ingreso-impresion')?.remove();
  document.getElementById('estilo-pagina-ingreso')?.remove();

  const contenedor = document.createElement('div');
  contenedor.id = 'ingreso-impresion';
  contenedor.innerHTML = documentoHtml(ingreso);

  // Va después del CSS de la tirilla (que pide 80 mm) para que esta hoja salga en carta.
  const estilo = document.createElement('style');
  estilo.id = 'estilo-pagina-ingreso';
  estilo.textContent = '@page { size: letter; margin: 15mm; }';

  document.body.append(contenedor, estilo);
  document.body.classList.add('imprimiendo-ingreso');

  const limpiar = () => {
    document.body.classList.remove('imprimiendo-ingreso');
    contenedor.remove();
    estilo.remove();
    window.removeEventListener('afterprint', limpiar);
  };
  window.addEventListener('afterprint', limpiar);
  window.print();
}

const plantilla = (usuario) =>
  cascaronHtml({
    usuario,
    rutaActual: '/inventario/ingresos',
    contenido: `
      <div class="cabecera-pagina">
        <h1>Documento de ingreso</h1>
        <p>Detalle de lo recibido de un pedido</p>
      </div>

      <section class="tarjeta seccion" aria-labelledby="t-documento">
        <div class="seccion-cabecera">
          <h2 id="t-documento">Ingreso de mercancía</h2>
          <div>
            <a class="btn" href="#/inventario/ingresos">Volver a ingresos</a>
            <span id="acciones"></span>
          </div>
        </div>
        <div id="mensaje" role="alert"></div>
        <div id="documento"><p class="texto-suave">Cargando documento…</p></div>
      </section>
    `,
  });

/** Anula el ingreso: pide el motivo (5 a 255 caracteres) y recarga el documento. */
function abrirAnulacion(ingreso) {
  abrirModal({
    contenedor: raiz,
    titulo: `Anular ${esc(ingreso.numero)}`,
    textoAccion: 'Anular ingreso',
    claseAccion: 'btn-peligro',
    cuerpo: `
      <p>Se anula el ingreso completo. Las unidades recibidas salen del inventario y el pedido vuelve a su estado anterior. No se puede deshacer.</p>
      ${campo('motivo', 'Motivo de la anulación', '<textarea id="motivo" maxlength="255" rows="3"></textarea>')}
    `,
    alConfirmar: async (form) => {
      const motivo = form.querySelector('#motivo').value.trim();
      const mensaje = motivo.length < 5 ? 'El motivo debe tener entre 5 y 255 caracteres.' : '';
      if (!marcar(form, 'motivo', mensaje)) return '';
      await api(`/ingresos/${ingreso.id}/anular`, { metodo: 'POST', cuerpo: { motivo } });
      return `Ingreso ${ingreso.numero} anulado correctamente.`;
    },
    alExito: async (texto) => {
      await cargarIngreso();
      $('#mensaje').innerHTML = `<p class="mensaje mensaje-exito">${esc(texto)}</p>`;
    },
  });
}

async function cargarIngreso() {
  const vista = estado;
  try {
    const { data } = await api(`/ingresos/${vista.id}`);
    if (vista !== estado || !esPantallaActual(vista.id)) return;
    vista.ingreso = data;
    $('#documento').innerHTML = documentoHtml(data);
    const botonAnular =
      vista.puedeAnular && data.estado === 'registrado'
        ? '<button type="button" class="btn btn-peligro" id="btn-anular">Anular ingreso</button> '
        : '';
    $('#acciones').innerHTML = `${botonAnular}<button type="button" class="btn btn-acento" id="btn-imprimir">Imprimir</button>`;
  } catch (error) {
    if (vista !== estado || !esPantallaActual(vista.id)) return;
    $('#documento').innerHTML = '';
    if (error.codigo !== 'NO_AUTENTICADO') {
      $('#mensaje').innerHTML = `<p class="mensaje mensaje-error">${esc(mensajeDe(error))}</p>`;
    }
  }
}

export function mostrarIngresoDocumento(contenedor, usuario, id) {
  raiz = contenedor;
  estado = {
    usuario,
    id,
    ingreso: null,
    puedeAnular: usuario.permisos?.includes('ingresos:anular') ?? false,
  };
  raiz.innerHTML = plantilla(usuario);
  activarCascaron(raiz);
  $('#acciones').addEventListener('click', (evento) => {
    if (!estado.ingreso) return;
    if (evento.target.closest('#btn-imprimir')) imprimirIngreso(estado.ingreso);
    if (evento.target.closest('#btn-anular')) abrirAnulacion(estado.ingreso);
  });
  cargarIngreso();
}