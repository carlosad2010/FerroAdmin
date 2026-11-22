import { esc } from './formato.js';

// Tabla y paginación compartidas (T35). Solo generan HTML: cada pantalla decide
// de dónde salen los datos y qué pasa al cambiar de página.

// --- Tabla ---------------------------------------------------------------------

/**
 * Devuelve el HTML de una tabla que en celular se ve como tarjetas apiladas
 * (el CSS usa el atributo data-label de cada celda).
 *
 * titulo    Texto oculto para lectores de pantalla (<caption>).
 * columnas  Lista de { titulo, celda, clase?, sinTitulo? }:
 *             titulo     encabezado de la columna (y la etiqueta en la vista de tarjetas)
 *             celda      (fila) => HTML de la celda. Quien llama pasa por esc() los datos de la API.
 *             clase      clase CSS opcional ('numero' alinea a la derecha, 'acciones' para botones)
 *             sinTitulo  true si el encabezado solo es para lectores de pantalla (columna de acciones)
 * filas     Los datos (un arreglo de objetos).
 * vacio     Mensaje cuando no hay filas.
 */
export function tablaHtml({ titulo, columnas, filas, vacio = 'No hay datos para mostrar.' }) {
  if (filas.length === 0) return `<p class="mensaje">${esc(vacio)}</p>`;

  const claseDe = (c) => (c.clase ? ` class="${c.clase}"` : '');
  const encabezados = columnas
    .map((c) => `<th scope="col"${claseDe(c)}>${c.sinTitulo ? `<span class="sr-only">${esc(c.titulo)}</span>` : esc(c.titulo)}</th>`)
    .join('');
  const etiqueta = (c) => (c.sinTitulo ? '' : ` data-label="${esc(c.titulo)}"`);
  const cuerpo = filas
    .map((fila) => `<tr>${columnas.map((c) => `<td${etiqueta(c)}${claseDe(c)}>${c.celda(fila)}</td>`).join('')}</tr>`)
    .join('');

  return `
    <div class="tabla-contenedor">
      <table class="tabla">
        <caption class="sr-only">${esc(titulo)}</caption>
        <thead><tr>${encabezados}</tr></thead>
        <tbody>${cuerpo}</tbody>
      </table>
    </div>
  `;
}

// --- Paginación numerada -----------------------------------------------------------

// Qué números de página se muestran: la primera, la última y la actual con sus vecinas.
// Donde se salta una sola página se muestra esa página; donde se saltan varias, un '…'.
// Ejemplo: paginasVisibles(5, 10) → [1, '…', 4, 5, 6, '…', 10]
export function paginasVisibles(actual, total) {
  const mostrar = new Set([1, total, actual - 1, actual, actual + 1].filter((n) => n >= 1 && n <= total));
  const orden = [...mostrar].sort((a, b) => a - b);
  const resultado = [];
  orden.forEach((n, i) => {
    const anterior = orden[i - 1];
    if (anterior !== undefined) {
      if (n - anterior === 2) resultado.push(anterior + 1);
      else if (n - anterior > 2) resultado.push('…');
    }
    resultado.push(n);
  });
  return resultado;
}

/**
 * HTML de la paginación a partir del `meta` que devuelve la API (contrato §3.1).
 * `nombre` es el plural de lo que se lista: "productos", "clientes"...
 */
export function paginacionHtml(meta, nombre = 'registros') {
  const { total, pagina, limite, totalPaginas } = meta;
  if (total === 0) return `<div class="paginacion"><p class="texto-suave" role="status">0 ${esc(nombre)}</p></div>`;

  const desde = (pagina - 1) * limite + 1;
  const hasta = Math.min(pagina * limite, total);

  const numeros = paginasVisibles(pagina, totalPaginas)
    .map((n) =>
      n === '…'
        ? '<span class="paginacion-puntos" aria-hidden="true">…</span>'
        : `<button class="btn btn-pequeno ${n === pagina ? 'btn-primario' : 'btn-secundario'}" type="button" data-pagina="${n}" aria-label="Página ${n}"${n === pagina ? ' aria-current="page"' : ''}>${n}</button>`
    )
    .join('');

  return `
    <div class="paginacion">
      <p class="texto-suave" role="status">Mostrando ${desde}–${hasta} de ${total} ${esc(nombre)}</p>
      <nav class="paginacion-botones" aria-label="Paginación">
        <button class="btn btn-secundario btn-pequeno" type="button" data-pagina="${pagina - 1}"${pagina <= 1 ? ' disabled' : ''}>Anterior</button>
        ${numeros}
        <button class="btn btn-secundario btn-pequeno" type="button" data-pagina="${pagina + 1}"${pagina >= totalPaginas ? ' disabled' : ''}>Siguiente</button>
      </nav>
    </div>
  `;
}

// Un solo listener para todos los botones de página. Se llama UNA vez sobre un contenedor
// que no se repinta; los botones se pueden volver a dibujar las veces que haga falta.
// `alCambiar(numero)` recibe la página pedida.
export function activarPaginacion(contenedor, alCambiar) {
  contenedor.addEventListener('click', (evento) => {
    const boton = evento.target.closest('button[data-pagina]');
    if (!boton || boton.disabled) return;
    alCambiar(Number(boton.dataset.pagina));
  });
}