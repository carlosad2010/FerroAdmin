// Validación de personas (clientes T38 y proveedores T37), reglas del CONTRATO_API.md §5.2.
// Son funciones puras: no tocan la base de datos ni req/res, así se pueden probar solas.

const PESOS_NIT = [3, 7, 13, 17, 19, 23, 29, 37, 41, 43, 47, 53, 59, 67, 71];
const TIPOS_PERSONA = ['natural', 'empresa'];
const TIPOS_DOCUMENTO = ['CC', 'CE', 'NIT', 'PASAPORTE'];

/** Dígito de verificación de un NIT (algoritmo de la DIAN, módulo 11). */
export const digitoNit = (numero) => {
  const suma = String(numero)
    .split('')
    .reverse()
    .reduce((total, digito, i) => total + Number(digito) * PESOS_NIT[i], 0);
  const resto = suma % 11;
  return String(resto > 1 ? 11 - resto : resto);
};

const esObjeto = (valor) => valor !== null && typeof valor === 'object' && !Array.isArray(valor);

// Texto recortado; vacío o ausente => ''. Si no es texto, devuelve null (dato inválido).
const leerTexto = (valor) => {
  if (valor === undefined || valor === null) return '';
  return typeof valor === 'string' ? valor.trim() : null;
};

/**
 * Valida el cuerpo de POST/PUT de clientes o proveedores.
 * Devuelve { valores, detalles }: si `detalles` trae algo, la entrada es inválida.
 */
export const validarPersona = (cuerpo, { correoObligatorio = false } = {}) => {
  const c = esObjeto(cuerpo) ? cuerpo : {};
  const detalles = [];
  const error = (campo, mensaje) => detalles.push({ campo, mensaje });
  const largo = (texto, min, max) => texto.length >= min && texto.length <= max;

  const tipoPersona = c.tipoPersona;
  if (!TIPOS_PERSONA.includes(tipoPersona)) error('tipoPersona', 'Debe ser natural o empresa');

  // Una empresa siempre usa NIT.
  const tipoDocumento = c.tipoDocumento;
  if (!TIPOS_DOCUMENTO.includes(tipoDocumento)) {
    error('tipoDocumento', 'Debe ser CC, CE, NIT o PASAPORTE');
  } else if (tipoPersona === 'empresa' && tipoDocumento !== 'NIT') {
    error('tipoDocumento', 'Una empresa usa NIT');
  }

  const numeroDocumento = leerTexto(c.numeroDocumento);
  if (!numeroDocumento) {
    error('numeroDocumento', 'El número de documento es obligatorio');
  } else if (tipoDocumento === 'PASAPORTE') {
    if (!/^[A-Za-z0-9]{5,20}$/.test(numeroDocumento)) {
      error('numeroDocumento', 'El pasaporte debe tener de 5 a 20 letras o números');
    }
  } else if (TIPOS_DOCUMENTO.includes(tipoDocumento) && !/^\d{5,15}$/.test(numeroDocumento)) {
    error('numeroDocumento', 'Debe tener solo dígitos, de 5 a 15');
  }

  // Dígito de verificación: solo con NIT. Con otro documento se ignora.
  let digitoVerificacion = null;
  if (tipoDocumento === 'NIT') {
    digitoVerificacion = leerTexto(c.digitoVerificacion);
    if (!digitoVerificacion || !/^\d$/.test(digitoVerificacion)) {
      error('digitoVerificacion', 'El dígito de verificación es obligatorio con NIT (un dígito)');
    } else if (/^\d{5,15}$/.test(numeroDocumento) && digitoVerificacion !== digitoNit(numeroDocumento)) {
      error('digitoVerificacion', 'El dígito de verificación no corresponde al NIT');
    }
  }

  // Nombres (natural) o razón social y contacto (empresa). Lo que no aplica se guarda como null.
  let nombres = null;
  let apellidos = null;
  let razonSocial = null;
  let contacto = null;
  if (tipoPersona === 'natural') {
    nombres = leerTexto(c.nombres);
    apellidos = leerTexto(c.apellidos);
    if (nombres === null || !largo(nombres, 2, 80)) error('nombres', 'Debe tener entre 2 y 80 caracteres');
    if (apellidos === null || !largo(apellidos, 2, 80)) error('apellidos', 'Debe tener entre 2 y 80 caracteres');
  } else if (tipoPersona === 'empresa') {
    razonSocial = leerTexto(c.razonSocial);
    if (razonSocial === null || !largo(razonSocial, 2, 150)) {
      error('razonSocial', 'Debe tener entre 2 y 150 caracteres');
    }
    contacto = leerTexto(c.contacto);
    if (contacto === null || (contacto !== '' && !largo(contacto, 2, 100))) {
      error('contacto', 'Debe tener entre 2 y 100 caracteres');
    }
    contacto = contacto || null;
  }

  // Teléfono: se aceptan espacios, guiones y un + inicial; se guardan solo dígitos (y el +).
  let telefono = null;
  const telefonoTexto = leerTexto(c.telefono);
  if (telefonoTexto === null) {
    error('telefono', 'El teléfono no es válido');
  } else if (telefonoTexto !== '') {
    const limpio = telefonoTexto.replace(/[\s-]/g, '');
    if (/^\+?\d{7,15}$/.test(limpio)) telefono = limpio;
    else error('telefono', 'Debe tener de 7 a 15 dígitos (puede empezar por +)');
  }

  // Correo: opcional en clientes, obligatorio en proveedores.
  let correo = null;
  const correoTexto = leerTexto(c.correo);
  if (correoTexto === null) {
    error('correo', 'El correo no es válido');
  } else if (correoTexto === '') {
    if (correoObligatorio) error('correo', 'El correo es obligatorio');
  } else if (correoTexto.length > 150 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correoTexto)) {
    error('correo', 'Escribe un correo válido (máximo 150 caracteres)');
  } else {
    correo = correoTexto.toLowerCase();
  }

  // Opcionales con largo máximo.
  const opcional = (campo, maximo) => {
    const texto = leerTexto(c[campo]);
    if (texto === null || texto.length > maximo) {
      error(campo, `Debe tener máximo ${maximo} caracteres`);
      return null;
    }
    return texto || null;
  };
  const direccion = opcional('direccion', 200);
  const ciudad = opcional('ciudad', 80);
  const notas = opcional('notas', 500);

  return {
    detalles,
    valores: {
      tipoPersona, tipoDocumento, numeroDocumento, digitoVerificacion,
      nombres, apellidos, razonSocial, contacto, telefono, correo, direccion, ciudad, notas,
    },
  };
};