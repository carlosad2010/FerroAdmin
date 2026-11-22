import { api } from './api.js';
import { validarClave, validarConfirmacion, marcarCampo } from './validaciones.js';
import { icono } from './componentes/formato.js';
import { abrirModal } from './componentes/modal.js';


// Menú de la cuenta y cambio de contraseña (T25, CONTRATO_API.md §11.5).
// No modifica inventario.js: trabaja sobre el encabezado que esa vista ya dibujó
// (.app-usuario) y reutiliza las clases del modal de GUIA_VISUAL.md.



// Campo de clave con candado y ojito, igual que en el login.
const campoClave = (id, etiqueta, autocompletar) => `
  <div class="campo">
    <label for="${id}">${etiqueta}</label>
    <div class="campo-control campo-clave">
      ${icono('i-candado')}
      <input type="password" id="${id}" name="${id}" autocomplete="${autocompletar}" aria-describedby="error-${id}" />
      <button type="button" class="btn-icono ver-clave" data-objetivo="${id}" aria-label="Mostrar clave">${icono('i-ojo')}</button>
    </div>
    <p class="error" id="error-${id}" aria-live="polite"></p>
  </div>
`;

// ---------- Menú desplegable ----------

export function activarMenuCuenta(contenedor) {
  const bloque = contenedor.querySelector('.app-usuario');
  if (!bloque) return;

  const nombre = bloque.querySelector('.app-usuario-nombre')?.textContent.trim() ?? '';

  // El avatar y el nombre pasan a estar dentro de un botón.
  const boton = document.createElement('button');
  boton.type = 'button';
  boton.className = 'cuenta-boton';
  boton.setAttribute('aria-haspopup', 'true');
  boton.setAttribute('aria-expanded', 'false');
  boton.setAttribute('aria-controls', 'menu-cuenta');
  boton.setAttribute('aria-label', `Opciones de la cuenta de ${nombre}`);
  boton.append(...bloque.childNodes);

  const menu = document.createElement('ul');
  menu.className = 'cuenta-menu';
  menu.id = 'menu-cuenta';
  menu.innerHTML = `
    <li><button type="button" class="cuenta-opcion" data-opcion="clave">${icono('i-candado')}Cambiar contraseña</button></li>
  `;

  bloque.classList.add('cuenta');
  bloque.append(boton, menu);

  const opcionClave = menu.querySelector('[data-opcion="clave"]');
  const abierto = () => boton.getAttribute('aria-expanded') === 'true';

  const abrir = () => {
    boton.setAttribute('aria-expanded', 'true');
    menu.classList.add('abierto');
    opcionClave.focus();
  };

  const cerrar = (devolverFoco = false) => {
    if (!abierto()) return;
    boton.setAttribute('aria-expanded', 'false');
    menu.classList.remove('abierto');
    if (devolverFoco) boton.focus();
  };

  boton.addEventListener('click', () => (abierto() ? cerrar() : abrir()));

  opcionClave.addEventListener('click', () => {
    cerrar(true); // el foco vuelve al botón del nombre; el modal lo recordará al cerrarse
    abrirCambioClave(contenedor);
  });

  bloque.addEventListener('keydown', (evento) => {
    if (evento.key === 'Escape') cerrar(true);
  });

  // Clic o foco fuera del menú: se cierra. Si la vista ya no está, se deja de escuchar.
  const fuera = (evento) => {
    if (!bloque.isConnected) {
      document.removeEventListener('click', fuera);
      document.removeEventListener('focusin', fuera);
      return;
    }
    if (!bloque.contains(evento.target)) cerrar();
  };
  document.addEventListener('click', fuera);
  document.addEventListener('focusin', fuera);
}
// ---------- Modal de cambio de contraseña ----------

// Ojitos: mostrar u ocultar cada clave. El modal llama a esta función al abrirse (alAbrir).
function activarOjitos(form) {
  form.querySelectorAll('.ver-clave').forEach((ojo) => {
    ojo.addEventListener('click', () => {
      const input = form.querySelector(`#${ojo.dataset.objetivo}`);
      const mostrando = input.type === 'text';
      input.type = mostrando ? 'password' : 'text';
      ojo.querySelector('use').setAttribute('href', mostrando ? '/iconos.svg#i-ojo' : '/iconos.svg#i-ojo-tachado');
      ojo.setAttribute('aria-label', mostrando ? 'Mostrar clave' : 'Ocultar clave');
    });
  });
}

function abrirCambioClave(contenedor) {
  abrirModal({
    titulo: 'Cambiar contraseña',
    textoAccion: 'Guardar contraseña',
    contenedor,
    cuerpo:
      campoClave('claveActual', 'Contraseña actual', 'current-password') +
      campoClave('claveNueva', 'Contraseña nueva', 'new-password') +
      campoClave('claveRepetida', 'Repetir contraseña nueva', 'new-password'),
    alAbrir: activarOjitos,
    alConfirmar: async (form) => {
      // Mismas reglas que el registro (validaciones.js) y además: la nueva distinta de la actual.
      const reglas = {
        claveActual: (valor) => (valor === '' ? 'Escribe tu contraseña actual.' : ''),
        claveNueva: (valor) =>
          validarClave(valor) ||
          (valor === form.claveActual.value ? 'La contraseña nueva debe ser distinta de la actual.' : ''),
        claveRepetida: (valor) => validarConfirmacion(form.claveNueva.value, valor),
      };
      const validos = Object.entries(reglas).map(([id, regla]) => marcarCampo(id, regla(form[id].value)));
      if (validos.includes(false)) return ''; // el modal sigue abierto

      // La repetición no se envía: ya se comprobó aquí (§11.5).
      await api('/auth/password', {
        metodo: 'PATCH',
        cuerpo: { claveActual: form.claveActual.value, claveNueva: form.claveNueva.value },
      });
      return 'Contraseña actualizada correctamente.';
    },
    alExito: (texto) => avisar(contenedor, texto),
  });
}
// Mensaje de éxito en el espacio de avisos de la vista (#aviso).
function avisar(contenedor, texto) {
  const aviso = contenedor.querySelector('#aviso');
  if (aviso) aviso.innerHTML = `<p class="mensaje mensaje-exito" role="status">${texto}</p>`;
}
