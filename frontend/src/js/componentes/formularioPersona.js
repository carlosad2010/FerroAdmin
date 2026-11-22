import { esc } from './formato.js';
import { campo, marcar } from './modal.js';
import { validarEmail } from '../validaciones.js';

// Formulario de persona natural o empresa (T35). Lo usan Clientes (T43) y Proveedores (T42).
// Las reglas son las del contrato §5.2. El servidor las vuelve a comprobar siempre:
// aquí solo se avisa antes de enviar.

// ---------- NIT: dígito de verificación (algoritmo de la DIAN, módulo 11) ----------

const PESOS_NIT = [3, 7, 13, 17, 19, 23, 29, 37, 41, 43, 47, 53, 59, 67, 71];

export function digitoNit(numero) {
  const suma = String(numero)
    .split('')
    .reverse() // los pesos se aplican desde el último dígito
    .reduce((total, digito, i) => total + Number(digito) * PESOS_NIT[i], 0);
  const resto = suma % 11;
  return String(resto > 1 ? 11 - resto : resto);
}

// ---------- Validación (función pura: recibe los datos y devuelve { campo: mensaje }) ----------

export function validarPersona(d, { correoObligatorio = false } = {}) {
  const errores = {};
  const largo = (texto, min, max) => texto.length >= min && texto.length <= max;

  if (d.tipoPersona === 'natural') {
    if (!largo(d.nombres, 2, 80)) errores.nombres = 'Escribe los nombres (de 2 a 80 caracteres).';
    if (!largo(d.apellidos, 2, 80)) errores.apellidos = 'Escribe los apellidos (de 2 a 80 caracteres).';
  } else {
    if (!largo(d.razonSocial, 2, 150)) errores.razonSocial = 'Escribe la razón social (de 2 a 150 caracteres).';
    if (d.contacto && !largo(d.contacto, 2, 100)) errores.contacto = 'El contacto debe tener de 2 a 100 caracteres.';
  }

  if (d.tipoDocumento === 'PASAPORTE') {
    if (!/^[A-Za-z0-9]{5,20}$/.test(d.numeroDocumento)) {
      errores.numeroDocumento = 'El pasaporte debe tener de 5 a 20 letras o números.';
    }
  } else if (!/^\d{5,15}$/.test(d.numeroDocumento)) {
    errores.numeroDocumento = 'Escribe solo números, de 5 a 15 dígitos.';
  }

  if (d.tipoDocumento === 'NIT' && !errores.numeroDocumento) {
    if (!/^\d$/.test(d.digitoVerificacion)) {
      errores.digitoVerificacion = 'Escribe el dígito de verificación (un solo número).';
    } else if (d.digitoVerificacion !== digitoNit(d.numeroDocumento)) {
      errores.digitoVerificacion = 'El dígito de verificación no corresponde a este NIT.';
    }
  }

  if (d.telefono) {
    const digitos = d.telefono.replace(/\D/g, '');
    if (!/^\+?[\d\s-]+$/.test(d.telefono) || digitos.length < 7 || digitos.length > 15) {
      errores.telefono = 'Escribe un teléfono de 7 a 15 dígitos (se permiten espacios y guiones).';
    }
  }

  if (d.correo || correoObligatorio) {
    const mensaje = validarEmail(d.correo);
    if (mensaje) errores.correo = mensaje;
  }

  if (d.direccion.length > 200) errores.direccion = 'La dirección no puede pasar de 200 caracteres.';
  if (d.ciudad.length > 80) errores.ciudad = 'La ciudad no puede pasar de 80 caracteres.';
  if (d.notas.length > 500) errores.notas = 'Las notas no pueden pasar de 500 caracteres.';

  return errores;
}

// ---------- HTML del formulario ----------

const DOCUMENTOS = {
  natural: [
    ['CC', 'Cédula de ciudadanía'],
    ['CE', 'Cédula de extranjería'],
    ['PASAPORTE', 'Pasaporte'],
  ],
  empresa: [['NIT', 'NIT']],
};

const opcionesDocumento = (tipo, actual) =>
  DOCUMENTOS[tipo]
    .map(([valor, texto]) => `<option value="${valor}"${valor === actual ? ' selected' : ''}>${texto}</option>`)
    .join('');

// `datos` es opcional: al editar se le pasa el cliente o proveedor que viene de la API.
export function camposPersonaHtml(datos = {}) {
  const tipo = datos.tipoPersona === 'empresa' ? 'empresa' : 'natural';
  const texto = (id, etiqueta, extra = '') =>
    campo(id, etiqueta, `<input id="${id}" name="${id}" type="text" value="${esc(datos[id] ?? '')}" ${extra} />`);

  return `
    ${campo('tipoPersona', 'Tipo de persona', `
      <select id="tipoPersona" name="tipoPersona">
        <option value="natural"${tipo === 'natural' ? ' selected' : ''}>Persona natural</option>
        <option value="empresa"${tipo === 'empresa' ? ' selected' : ''}>Empresa</option>
      </select>`)}

    <div data-grupo="natural"${tipo === 'natural' ? '' : ' hidden'}>
      ${texto('nombres', 'Nombres', 'autocomplete="off" maxlength="80"')}
      ${texto('apellidos', 'Apellidos', 'autocomplete="off" maxlength="80"')}
    </div>

    <div data-grupo="empresa"${tipo === 'empresa' ? '' : ' hidden'}>
      ${texto('razonSocial', 'Razón social', 'autocomplete="off" maxlength="150"')}
      ${texto('contacto', 'Persona de contacto (opcional)', 'autocomplete="off" maxlength="100"')}
    </div>

    ${campo('tipoDocumento', 'Tipo de documento', `
      <select id="tipoDocumento" name="tipoDocumento">${opcionesDocumento(tipo, datos.tipoDocumento)}</select>`)}
    ${texto('numeroDocumento', 'Número de documento', 'inputmode="numeric" autocomplete="off" maxlength="20"')}

    <div data-grupo="empresa"${tipo === 'empresa' ? '' : ' hidden'}>
      ${texto('digitoVerificacion', 'Dígito de verificación', 'inputmode="numeric" autocomplete="off" maxlength="1"')}
    </div>

    ${texto('telefono', 'Teléfono (opcional)', 'inputmode="tel" autocomplete="off" maxlength="20"')}
    ${texto('correo', 'Correo', 'inputmode="email" autocomplete="off" maxlength="150"')}
    ${texto('direccion', 'Dirección (opcional)', 'autocomplete="off" maxlength="200"')}
    ${texto('ciudad', 'Ciudad (opcional)', 'autocomplete="off" maxlength="80"')}
    ${campo('notas', 'Notas (opcional)', `<textarea id="notas" name="notas" rows="3" maxlength="500">${esc(datos.notas ?? '')}</textarea>`)}
  `;
}

// ---------- Comportamiento: mostrar u ocultar según el tipo ----------

// Se pasa a `alAbrir` del modal: abrirModal({ ..., alAbrir: activarFormularioPersona })
export function activarFormularioPersona(form) {
  const tipoPersona = form.querySelector('#tipoPersona');
  const tipoDocumento = form.querySelector('#tipoDocumento');
  const numero = form.querySelector('#numeroDocumento');

  // El pasaporte lleva letras: el teclado del celular debe permitirlas.
  const ajustarTeclado = () => {
    numero.inputMode = tipoDocumento.value === 'PASAPORTE' ? 'text' : 'numeric';
  };

  tipoPersona.addEventListener('change', () => {
    for (const grupo of form.querySelectorAll('[data-grupo]')) {
      grupo.hidden = grupo.dataset.grupo !== tipoPersona.value;
    }
    tipoDocumento.innerHTML = opcionesDocumento(tipoPersona.value);
    ajustarTeclado();
  });
  tipoDocumento.addEventListener('change', ajustarTeclado);
  ajustarTeclado();
}

// ---------- Leer el formulario ----------

const CAMPOS = [
  'tipoPersona', 'tipoDocumento', 'numeroDocumento', 'digitoVerificacion',
  'nombres', 'apellidos', 'razonSocial', 'contacto',
  'telefono', 'correo', 'direccion', 'ciudad', 'notas',
];
const SOLO_NATURAL = ['nombres', 'apellidos'];
const SOLO_EMPRESA = ['razonSocial', 'contacto', 'digitoVerificacion'];

// Valida y marca los errores bajo cada campo.
// Devuelve el objeto listo para enviar a la API, o null si algo está mal (el modal sigue abierto).
export function leerPersona(form, opciones) {
  const datos = Object.fromEntries(
    CAMPOS.map((id) => [id, form.querySelector(`#${id}`)?.value.trim() ?? '']),
  );

  const errores = validarPersona(datos, opciones);
  for (const id of CAMPOS) marcar(form, id, errores[id] ?? '');
  if (Object.keys(errores).length > 0) return null;

  // Solo viaja lo que aplica al tipo de persona y no está vacío (el PUT reemplaza todos los campos).
  const sobran = datos.tipoPersona === 'natural' ? SOLO_EMPRESA : SOLO_NATURAL;
  return Object.fromEntries(
    CAMPOS.filter((id) => !sobran.includes(id) && datos[id] !== '').map((id) => [id, datos[id]]),
  );
}