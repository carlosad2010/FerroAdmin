import { obtenerSesion, activarLogin, activarRegistro, alCambiarSesionEnOtraPestana } from './auth.js';
import { mostrarInventario } from './inventario.js';
import { montarRecuperar, montarRestablecer } from './recuperacion.js'; // LINEA NUEVA
import { mostrarDashboard } from './dashboard.js'; // T33
import { mostrarGestion } from './gestion.js';
import { mostrarDescuentos } from './descuentos.js';
import { mostrarPedidos } from './pedidos.js';
import { mostrarClientes } from './clientes.js'; // T43
import { mostrarProveedores } from './proveedores.js'; // T42
import { mostrarVentasHistorial } from './ventasHistorial.js'; // T54
import { mostrarIngresos } from './ingresos.js'; // T66
import { mostrarNuevoIngreso } from './ingresoNuevo.js'; // T66
import { mostrarIngresoDocumento } from './ingresoDocumento.js'; // T66
import { mostrarPos } from './pos.js'; // T53

const vista = document.getElementById('vista');

// Cascarón de login/registro (está en index.html) y contenedor de las vistas
// internas (inventario y 404). Solo uno de los dos está en la página a la vez.
const cascaronAuth = document.querySelector('.auth');
const cascaronApp = document.createElement('div');

function mostrarCascaron(visible, oculto) {
  oculto.remove();
  if (!visible.isConnected) document.body.prepend(visible);
}

// Icono del sprite /iconos.svg (decorativo: lo oculta del lector de pantalla)
const icono = (nombre) =>
  `<svg class="icono" aria-hidden="true" focusable="false"><use href="/iconos.svg#${nombre}" /></svg>`;

// Botón para mostrar u ocultar la clave del campo indicado
const botonOjito = (objetivo) =>
  `<button type="button" class="btn-icono ver-clave" data-objetivo="${objetivo}" aria-label="Mostrar clave">${icono('i-ojo')}</button>`;

const plantillaLogin = `
  <h1>Iniciar sesión</h1>
  <p class="auth-subtitulo">Ingresa para gestionar tu inventario.</p>

  <form id="form-login" novalidate>
    <div class="campo">
      <label for="email">Correo electrónico</label>
      <div class="campo-control">
        ${icono('i-correo')}
        <input type="email" id="email" name="email" autocomplete="email" placeholder="tu@ferreteria.co" required />
      </div>
      <p class="error" id="error-email" aria-live="polite"></p>
    </div>
    <div class="campo">
      <label for="password">Clave</label>
      <div class="campo-control campo-clave">
        ${icono('i-candado')}
        <input type="password" id="password" name="password" autocomplete="current-password" placeholder="••••••••" required />
        ${botonOjito('password')}
      </div>
      <p class="error" id="error-password" aria-live="polite"></p>
    </div>
    
   
    <div id="captcha-bloque"></div>
    <button type="submit" class="btn btn-primario btn-grande btn-bloque">Entrar ${icono('i-flecha')}</button>
    <p class="error" id="error-general" aria-live="polite"></p>
  </form>
    <p class="auth-alterno"><a href="#/recuperar">¿Olvidaste tu clave?</a></p>
  <p class="auth-alterno">¿No tienes cuenta? <a href="#/registro">Registrar</a></p>
`;

const plantillaRegistro = `
  <h1>Crear cuenta</h1>
  <p class="auth-subtitulo">Regístrate para empezar a gestionar tu inventario.</p>

  <form id="form-registro" novalidate>
    <div class="campo">
      <label for="name">Nombre</label>
      <div class="campo-control">
        ${icono('i-usuario')}
        <input type="text" id="name" name="name" autocomplete="name" placeholder="Nombre y apellido" required />
      </div>
      <p class="error" id="error-name" aria-live="polite"></p>
    </div>
    <div class="campo">
      <label for="email">Correo electrónico</label>
      <div class="campo-control">
        ${icono('i-correo')}
        <input type="email" id="email" name="email" autocomplete="email" placeholder="tu@ferreteria.co" required />
      </div>
      <p class="error" id="error-email" aria-live="polite"></p>
    </div>
    <div class="campo">
      <label for="password">Clave</label>
      <div class="campo-control campo-clave">
        ${icono('i-candado')}
        <input type="password" id="password" name="password" autocomplete="new-password" placeholder="••••••••" required />
        ${botonOjito('password')}
      </div>
      <p class="error" id="error-password" aria-live="polite"></p>
    </div>
    <div class="campo">
      <label for="password2">Confirmar clave</label>
      <div class="campo-control campo-clave">
        ${icono('i-candado')}
        <input type="password" id="password2" name="password2" autocomplete="new-password" placeholder="••••••••" required />
        ${botonOjito('password2')}
      </div>
      <p class="error" id="error-password2" aria-live="polite"></p>
    </div>

    <fieldset class="campo campo-opciones">
      <legend>¿Eres empleado?</legend>
      <label class="opcion"><input type="radio" name="esEmpleado" value="si" /> Sí</label>
      <label class="opcion"><input type="radio" name="esEmpleado" value="no" /> No</label>
      <p class="campo-ayuda">Si no eres empleado, se envía una solicitud para ser Administrador que otro administrador debe aprobar. Mientras tanto trabajas como Empleado.</p>
      <p class="error" id="error-esEmpleado" aria-live="polite"></p>
    </fieldset>

    <div id="captcha-bloque"></div>
    <button type="submit" class="btn btn-primario btn-grande btn-bloque">Registrarme ${icono('i-flecha')}</button>
    <p class="error" id="error-general" aria-live="polite"></p>
  </form>
  <p class="auth-alterno">¿Ya tienes cuenta? <a href="#/login">Iniciar sesión</a></p>
`;

function activarOjitos() {
  document.querySelectorAll('.ver-clave').forEach((boton) => {
    boton.addEventListener('click', () => {
      const input = document.getElementById(boton.dataset.objetivo);
      const mostrando = input.type === 'text';

      input.type = mostrando ? 'password' : 'text';
      boton.querySelector('use').setAttribute('href', mostrando ? '/iconos.svg#i-ojo' : '/iconos.svg#i-ojo-tachado');
      boton.setAttribute('aria-label', mostrando ? 'Mostrar clave' : 'Ocultar clave');
    });
  });
}

function mostrarAuth(esRegistro) {
  mostrarCascaron(cascaronAuth, cascaronApp);
  cascaronApp.innerHTML = '';
  vista.innerHTML = esRegistro ? plantillaRegistro : plantillaLogin;
  document.title = esRegistro ? 'Registro | FerroAdmin' : 'Iniciar sesión | FerroAdmin';
  activarOjitos();
  if (esRegistro) activarRegistro();
  else activarLogin();
}

function mostrar404() {
  mostrarCascaron(cascaronApp, cascaronAuth);
  document.title = 'Página no encontrada | FerroAdmin';
  cascaronApp.innerHTML = `
    <main class="contenedor vista-404">
      <p class="codigo">404</p>
      <h1>Página no encontrada</h1>
      <a class="btn btn-acento" href="#/">Volver al inicio</a>
    </main>
  `;
}

function mostrarSinPermiso() {
  mostrarCascaron(cascaronApp, cascaronAuth);
  document.title = 'Sin permiso | FerroAdmin';
  cascaronApp.innerHTML = `
    <main class="contenedor vista-404">
      <p class="codigo">403</p>
      <h1>No tienes permiso</h1>
      <p>Tu rol no puede acceder a esta pantalla.</p>
      <a class="btn btn-acento" href="#/dashboard">Volver al inicio</a>
    </main>
  `;
}

// Cada cambio de ruta recibe un número: si mientras se consulta la sesión
// el usuario cambia otra vez de ruta, la respuesta vieja se descarta.
let navegacion = 0;

// Id del usuario con el que se dibujó la pantalla actual (null = sin sesión).
// undefined en las pantallas que no dependen de la sesión (registro y
// recuperación de clave), para no borrar lo que la persona está escribiendo.
let sesionMostrada;

// Rutas protegidas de la aplicación interna.
async function mostrarVista() {
  const turno = ++navegacion;
  const hash = location.hash.replace(/^#/, '') || '/';
  const [ruta, consulta = ''] = hash.split('?'); // LINEA NUEVA: separa "/restablecer" de "?token=..."

  // LINEA NUEVA (bloque): pantallas públicas de recuperación de clave
  if (ruta === '/recuperar' || ruta === '/restablecer') {
    sesionMostrada = undefined;
    mostrarCascaron(cascaronAuth, cascaronApp);
    cascaronApp.innerHTML = '';
    if (ruta === '/recuperar') montarRecuperar(vista);
    else montarRestablecer(vista, new URLSearchParams(consulta).get('token') || '');
    return;
  }

  const rutaIngreso = ruta.match(/^\/inventario\/ingresos\/(\d+)$/); // T66: documento de un ingreso
  if (
    !rutaIngreso &&
    ![
      '/', '/login', '/registro', '/dashboard', '/inventario', '/productos',
      '/pedidos', '/clientes', '/proveedores', '/ventas', '/ventas/historial',
      '/inventario/ingresos', '/inventario/ingresos/nuevo',
      '/gestion', '/gestion/descuentos', '/sin-permiso',
    ].includes(ruta)
  ) {
    mostrar404();
    return;
  }

  const usuario = await obtenerSesion();
  if (turno !== navegacion) return;
  sesionMostrada = ruta === '/registro' ? undefined : (usuario?.id ?? null);

  // Las rutas internas requieren sesión; "/" y "/login" con sesión van al Dashboard (T33).
  if (ruta === '/registro') {
    mostrarAuth(true);
  } else if (!usuario) {
    if (ruta === '/login') mostrarAuth(false);
    else location.hash = '#/login';
  } else if (ruta === '/dashboard') {
    // T33: inicio de la aplicación interna.
    if (!usuario.permisos?.includes('dashboard:ver')) {
      location.hash = '#/sin-permiso';
      return;
    }
    mostrarCascaron(cascaronApp, cascaronAuth);
    document.title = 'Dashboard | FerroAdmin';
    mostrarDashboard(cascaronApp, usuario);
  } else if (ruta === '/inventario' || ruta === '/productos') {
    // T34: como las demás rutas, se comprueba el permiso (§1.2: productos:ver).
    if (!usuario.permisos?.includes('productos:ver')) {
      location.hash = '#/sin-permiso';
      return;
    }
    mostrarCascaron(cascaronApp, cascaronAuth);
    document.title = `${ruta === '/productos' ? 'Productos' : 'Inventario'} | FerroAdmin`;
        mostrarInventario(cascaronApp, usuario, ruta === '/productos', new URLSearchParams(consulta).get('estado') ?? '');
    } else if (ruta === '/pedidos') {
    if (!usuario.permisos?.includes('pedidos:editar')) {
      location.hash = '#/sin-permiso';
      return;
    }
    mostrarCascaron(cascaronApp, cascaronAuth);
    document.title = 'Pedidos | FerroAdmin';
    mostrarPedidos(cascaronApp, usuario);
  } else if (ruta === '/clientes') {
    // T43: pantalla de clientes
    if (!usuario.permisos?.includes('clientes:editar')) {
      location.hash = '#/sin-permiso';
      return;
    }
    mostrarCascaron(cascaronApp, cascaronAuth);
    document.title = 'Clientes | FerroAdmin';
    mostrarClientes(cascaronApp, usuario);
    } else if (ruta === '/proveedores') {
    // T42: pantalla de proveedores
    if (!usuario.permisos?.includes('proveedores:ver')) {
      location.hash = '#/sin-permiso';
      return;
    }
    mostrarCascaron(cascaronApp, cascaronAuth);
    document.title = 'Proveedores | FerroAdmin';
    mostrarProveedores(cascaronApp, usuario);
  } else if (ruta === '/ventas') {
    // T53: punto de venta (POS)
    if (!usuario.permisos?.includes('ventas:crear')) {
      location.hash = '#/sin-permiso';
      return;
    }
    mostrarCascaron(cascaronApp, cascaronAuth);
    document.title = 'Ventas | FerroAdmin';
    mostrarPos(cascaronApp, usuario);
  } else if (ruta === '/ventas/historial') {
    // T54: historial de ventas (el empleado ve solo las suyas; lo decide el servidor)
    if (!usuario.permisos?.includes('ventas:crear')) {
      location.hash = '#/sin-permiso';
      return;
    }
    mostrarCascaron(cascaronApp, cascaronAuth);
    document.title = 'Historial de ventas | FerroAdmin';
    mostrarVentasHistorial(cascaronApp, usuario);
  } else if (ruta === '/inventario/ingresos') {
    // T66: lista de ingresos de mercancía
    if (!usuario.permisos?.includes('ingresos:ver')) {
      location.hash = '#/sin-permiso';
      return;
    }
    mostrarCascaron(cascaronApp, cascaronAuth);
    document.title = 'Ingresos | FerroAdmin';
    mostrarIngresos(cascaronApp, usuario);
  } else if (ruta === '/inventario/ingresos/nuevo') {
    // T66: registrar un ingreso (también se llega desde "Recibir mercancía" con ?pedido=ID)
    if (!usuario.permisos?.includes('ingresos:crear')) {
      location.hash = '#/sin-permiso';
      return;
    }
    mostrarCascaron(cascaronApp, cascaronAuth);
    document.title = 'Nuevo ingreso | FerroAdmin';
    mostrarNuevoIngreso(cascaronApp, usuario, new URLSearchParams(consulta).get('pedido') ?? '');
  } else if (rutaIngreso) {
    // T66: documento de un ingreso (imprimible en hoja carta)
    if (!usuario.permisos?.includes('ingresos:ver')) {
      location.hash = '#/sin-permiso';
      return;
    }
    mostrarCascaron(cascaronApp, cascaronAuth);
    document.title = 'Documento de ingreso | FerroAdmin';
    mostrarIngresoDocumento(cascaronApp, usuario, Number(rutaIngreso[1]));
  } else if (ruta === '/gestion') {
    
    if (!usuario.permisos?.includes('usuarios:gestionar')) {
      location.hash = '#/sin-permiso';
      return;
    }
    mostrarCascaron(cascaronApp, cascaronAuth);
    document.title = 'Gestión | FerroAdmin';
    mostrarGestion(cascaronApp, usuario);
  } else if (ruta === '/gestion/descuentos') {
    if (!usuario.permisos?.includes('descuentos:gestionar')) {
      location.hash = '#/sin-permiso';
      return;
    }
    mostrarCascaron(cascaronApp, cascaronAuth);
    document.title = 'Descuentos | Gestión | FerroAdmin';
    mostrarDescuentos(cascaronApp, usuario);
  } else if (ruta === '/sin-permiso') {
    mostrarSinPermiso();
  } else {
    location.hash = '#/dashboard';
  }
}
// Aislamiento de sesión: si en otra pestaña se entró con otra cuenta o se
// cerró la sesión, esta pestaña no puede seguir mostrando la cuenta anterior
// (lo que se hiciera aquí ya se ejecutaría con la otra cuenta).
// Se revisa al volver a la pestaña y cuando otra pestaña avisa del cambio.
async function revisarSesion() {
  if (sesionMostrada === undefined || document.visibilityState !== 'visible') return;
  const usuario = await obtenerSesion();
  if ((usuario?.id ?? null) !== sesionMostrada) mostrarVista();
}

window.addEventListener('hashchange', mostrarVista);
document.addEventListener('visibilitychange', revisarSesion);
window.addEventListener('focus', revisarSesion);
alCambiarSesionEnOtraPestana(revisarSesion);
mostrarVista();
