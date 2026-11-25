import { cascaronHtml, activarCascaron, opcionesDelMenu } from './componentes/cascaron.js';
import { esc, icono } from './componentes/formato.js';

// Pantalla de inicio #/dashboard (T33, CONTRATO_API.md §1.2).
// La T33 deja la ruta, el cascarón y los espacios donde las siguientes tareas
// pintan sus piezas; cada espacio está vacío hasta que su tarea lo llene:
//   #dashboard-resumen     → T45 tarjetas de resumen (usa GET /api/dashboard/resumen, T31)
//   #dashboard-stock-bajo  → T46 panel "Stock bajo" (GET /api/productos?estado=bajo, T32)
//   #dashboard-actividad   → T59 actividad reciente (GET /api/actividad, T40)
//   #dashboard-ventas      → T61 ventas y ranking (T60)
//   #dashboard-inventario  → T58 tabla de inventario
// Mientras tanto, la pantalla muestra accesos directos a lo que el usuario puede abrir.

const primerNombre = (nombre) => (nombre ?? '').trim().split(/\s+/)[0] ?? '';

const accesosHtml = (usuario) => {
  const opciones = opcionesDelMenu(usuario)
    .flatMap(({ opciones }) => opciones)
    .filter((opcion) => opcion.ruta !== '/dashboard');
  if (opciones.length === 0) return '';

  return `
    <section class="tarjeta seccion" aria-labelledby="t-accesos">
      <div class="seccion-cabecera"><h2 id="t-accesos">Accesos directos</h2></div>
      <ul class="dashboard-accesos">
        ${opciones
          .map(
            (opcion) => `
              <li><a class="btn btn-secundario" href="#${opcion.ruta}">${icono(opcion.icono)}${esc(opcion.texto)}</a></li>`
          )
          .join('')}
      </ul>
    </section>`;
};

const contenido = (usuario) => `
  <div class="cabecera-pagina">
    <h1>Dashboard</h1>
    <p>Hola, ${esc(primerNombre(usuario.nombre))}. Este es el resumen de tu ferretería.</p>
  </div>

  <div class="dashboard-espacio" id="dashboard-resumen"></div>
  <div class="dashboard-columnas">
    <div class="dashboard-espacio" id="dashboard-stock-bajo"></div>
    <div class="dashboard-espacio" id="dashboard-actividad"></div>
  </div>
  <div class="dashboard-espacio" id="dashboard-ventas"></div>
  <div class="dashboard-espacio" id="dashboard-inventario"></div>

  ${accesosHtml(usuario)}
`;

export function mostrarDashboard(raiz, usuario) {
  raiz.innerHTML = cascaronHtml({
    usuario,
    rutaActual: '/dashboard',
    buscador: null,
    contenido: contenido(usuario),
  });
  activarCascaron(raiz);
}
