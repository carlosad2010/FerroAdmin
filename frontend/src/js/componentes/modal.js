import { ErrorApi } from '../api.js';

// Modal único de la aplicación (T35). Reemplaza los de inventario.js y cuenta.js.
// Se encarga de lo común: abrir, cerrar (Cancelar, clic afuera o Esc), atrapar el foco,
// bloquear el botón mientras envía y mostrar los errores de la API bajo cada campo (§3.2).
// Lo propio de cada pantalla entra por parámetros.

const mensajeDe = (error) =>
  error instanceof ErrorApi ? error.message : 'Ocurrió un error inesperado.';

// Un campo de formulario con su etiqueta y su espacio para el mensaje de error.
// `control` es el <input> o <select> ya escrito en HTML.
export const campo = (id, etiqueta, control) => `
  <div class="campo">
    <label for="${id}">${etiqueta}</label>
    ${control}
    <p class="error" id="error-${id}" aria-live="polite"></p>
  </div>
`;

// Escribe el mensaje bajo el campo. Devuelve true si el campo es válido (mensaje vacío).
export function marcar(form, id, mensaje) {
  const control = form.querySelector(`#${id}`);
  const error = form.querySelector(`#error-${id}`);
  if (!control || !error) return false;
  error.textContent = mensaje;
  control.setAttribute('aria-invalid', mensaje ? 'true' : 'false');
  return mensaje === '';
}

/**
 * Abre un modal con un formulario y devuelve el <form>.
 *
 * titulo         HTML del título (si lleva datos de la API, el que llama los pasa por esc()).
 * cuerpo         HTML con los campos del formulario.
 * textoAccion    Texto del botón principal ("Guardar", "Eliminar"...).
 * claseAccion    Clase del botón principal (por defecto 'btn-primario').
 * alConfirmar    async (form) => devuelve el texto de éxito, o '' si la validación local falló
 *                (no se cierra el modal). Si lanza un error, se muestra en el modal.
 * alExito        (texto) => se llama después de cerrar, solo si salió bien.
 * alCerrar       () => se llama siempre que el modal se cierra.
 * alAbrir        (form) => para preparar cosas propias (por ejemplo, los "ojitos" de las claves).
 * campoConflicto id del campo donde se muestra un 409 CONFLICTO (por ejemplo, 'nombre').
 * contenedor     Dónde se inserta el modal (por defecto, el body).
 * focoAlCerrar   () => elemento que recibe el foco si el que abrió el modal ya no existe.
 */
export function abrirModal({
  titulo,
  cuerpo,
  textoAccion,
  claseAccion = 'btn-primario',
  alConfirmar,
  alExito,
  alCerrar,
  alAbrir,
  campoConflicto,
  contenedor = document.body,
  focoAlCerrar,
}) {
  const origen = document.activeElement; // para devolverle el foco al cerrar
  const fondo = document.createElement('div');
  fondo.className = 'modal-fondo';
  fondo.innerHTML = `
    <div class="modal" role="dialog" aria-modal="true" aria-labelledby="modal-titulo">
      <h2 id="modal-titulo">${titulo}</h2>
      <form novalidate>
        ${cuerpo}
        <p class="error" id="error-modal" aria-live="polite"></p>
        <div class="modal-acciones">
          <button class="btn btn-secundario" type="button" data-cerrar>Cancelar</button>
          <button class="btn ${claseAccion}" type="submit">${textoAccion}</button>
        </div>
      </form>
    </div>
  `;
  contenedor.append(fondo);

  const form = fondo.querySelector('form');
  const errorGeneral = form.querySelector('#error-modal');
  const enfocables = () =>
    [...fondo.querySelectorAll('input, select, textarea, button')].filter((el) => !el.disabled);

  const cerrar = () => {
    fondo.remove();
    alCerrar?.();
    (origen?.isConnected ? origen : focoAlCerrar?.())?.focus();
  };

  // Cerrar: botón Cancelar, clic en el fondo oscuro o tecla Esc.
  fondo.querySelector('[data-cerrar]').addEventListener('click', cerrar);
  fondo.addEventListener('mousedown', (evento) => {
    if (evento.target === fondo) cerrar();
  });
  fondo.addEventListener('keydown', (evento) => {
    if (evento.key === 'Escape') {
      cerrar();
      return;
    }
    if (evento.key !== 'Tab') return;

    // El foco da la vuelta dentro del modal en lugar de salir a la página de atrás.
    const lista = enfocables();
    const primero = lista[0];
    const ultimo = lista[lista.length - 1];
    if (evento.shiftKey && document.activeElement === primero) {
      evento.preventDefault();
      ultimo.focus();
    } else if (!evento.shiftKey && document.activeElement === ultimo) {
      evento.preventDefault();
      primero.focus();
    }
  });

  form.addEventListener('submit', async (evento) => {
    evento.preventDefault();
    const enviar = form.querySelector('button[type="submit"]');
    errorGeneral.textContent = '';
    enviar.disabled = true; // evita enviar dos veces con doble clic

    try {
      const exito = await alConfirmar(form);
      if (!exito) {
        // La validación local falló: el modal sigue abierto en el primer campo con error.
        enviar.disabled = false;
        form.querySelector('[aria-invalid="true"]')?.focus();
        return;
      }
      cerrar();
      await alExito?.(exito);
    } catch (error) {
      enviar.disabled = false;
      if (error.codigo === 'NO_AUTENTICADO') return; // api.js ya lleva al login

      // Los errores de la API con campo van bajo ese campo; los demás, abajo del formulario.
      let sinCampo = error.detalles?.length ? '' : mensajeDe(error);
      for (const detalle of error.detalles ?? []) {
        if (form.querySelector(`#error-${detalle.campo}`)) marcar(form, detalle.campo, detalle.mensaje);
        else sinCampo = detalle.mensaje;
      }
      if (error.codigo === 'CONFLICTO' && campoConflicto && form.querySelector(`#${campoConflicto}`)) {
        marcar(form, campoConflicto, error.message);
        sinCampo = '';
      }
      errorGeneral.textContent = sinCampo;
      form.querySelector('[aria-invalid="true"]')?.focus();
    }
  });

  alAbrir?.(form);
  (form.querySelector('input, select, textarea') ?? fondo.querySelector('[data-cerrar]')).focus();
  return form;
}