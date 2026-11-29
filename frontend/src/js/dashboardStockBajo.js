import { api, ErrorApi } from './api.js';
import { esc, icono } from './componentes/formato.js';
import { tablaHtml } from './componentes/tabla.js';

// Panel "Stock bajo" del Dashboard (T46, CONTRATO_API.md §1.2 y §5.5).
// Los 4 productos con menos unidades entre los de stock bajo (1 a 5 unidades),
// del que tiene menos al que tiene más, con un enlace al inventario completo.
// Es de solo lectura. Vive en su propio archivo, como la tabla de la T58,
// para que dashboard.js solo tenga que llamarlo.

const PRODUCTOS_A_MOSTRAR = 4;

const puede = (usuario, permiso) => Array.isArray(usuario?.permisos) && usuario.permisos.includes(permiso);

const COLUMNAS = [
  { titulo: 'Producto', celda: (p) => `<strong>${esc(p.nombre)}</strong>` },
  { titulo: 'Stock', clase: 'numero', celda: (p) => `${p.stock} ${p.stock === 1 ? 'unidad' : 'unidades'}` },
];

const seccionHtml = (cuerpo, ocupado = false) => `
  <section class="tarjeta seccion" aria-labelledby="t-stock-bajo" aria-busy="${ocupado}">
    <div class="seccion-cabecera">
      <h2 id="t-stock-bajo">Stock bajo</h2>
       <a class="btn btn-secundario btn-pequeno" href="#/inventario?estado=bajo">Ver todos ${icono('i-flecha', 'icono-sm')}</a>
    </div>
    ${cuerpo}
  </section>`;

let carga = 0; // número de la última carga: si llega una respuesta vieja, se descarta

export async function mostrarStockBajoDashboard(raiz, usuario) {
  const espacio = raiz.querySelector('#dashboard-stock-bajo');
  if (!espacio || !puede(usuario, 'productos:ver')) return;

  const turno = ++carga;
  espacio.innerHTML = seccionHtml('<p class="texto-suave">Cargando productos…</p>', true);

  const parametros = new URLSearchParams({
    estado: 'bajo',
    orden: 'stock',
    direccion: 'asc',
    limite: PRODUCTOS_A_MOSTRAR,
  });

  try {
    const { data } = await api(`/productos?${parametros}`);
    if (turno !== carga || !espacio.isConnected) return; // el usuario ya se fue a otra pantalla
    espacio.innerHTML = seccionHtml(
      tablaHtml({
        titulo: 'Los productos con menos unidades',
        columnas: COLUMNAS,
        filas: data,
        vacio: 'No hay productos con stock bajo. ¡Todo en orden!',
      })
    );
  } catch (error) {
    if (turno !== carga || !espacio.isConnected) return;
    if (error.codigo === 'NO_AUTENTICADO') return; // api.js ya lleva al login
    const mensaje = error instanceof ErrorApi ? error.message : 'Ocurrió un error inesperado.';
    espacio.innerHTML = seccionHtml(`
      <p class="mensaje mensaje-error" role="alert">${esc(mensaje)}</p>
      <button class="btn btn-secundario" type="button" data-reintentar>Reintentar</button>`);
    espacio.querySelector('[data-reintentar]').addEventListener('click', () => mostrarStockBajoDashboard(raiz, usuario));
  }
}