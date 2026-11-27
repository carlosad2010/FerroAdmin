import 'dotenv/config';
import nodemailer from 'nodemailer';

// Servicio de correo (T21). Las credenciales viven en backend/.env (SMTP_*),
// nunca en el código. En desarrollo se usa una cuenta de Ethereal, que captura
// los mensajes sin entregarlos a nadie.
const transporte = nodemailer.createTransport({
  host: process.env.SMTP_HOST,
  port: Number(process.env.SMTP_PORT),
  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
  },
});

// Remitente que verá quien reciba el correo.
const REMITENTE = '"FerroAdmin" <no-responder@ferroadmin.local>';

// Envía un correo. Devuelve la respuesta de nodemailer; en Ethereal sirve
// para sacar el enlace con nodemailer.getTestMessageUrl(info).
export async function enviarCorreo({ para, asunto, texto, html }) {
  return transporte.sendMail({ from: REMITENTE, to: para, subject: asunto, text: texto, html });
}

// Escapa el texto del usuario antes de ponerlo dentro del HTML del correo.
const escaparHtml = (texto) =>
  String(texto).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export async function enviarAlertaStock({ para, stockBajo, agotados }, enviar = enviarCorreo) {
  const fecha = new Intl.DateTimeFormat('es-CO', {
    dateStyle: 'short',
    timeZone: 'America/Bogota',
  }).format(new Date());
  const listaTexto = (productos) =>
    productos.length
      ? productos.map((producto) => `- ${producto.nombre}: ${producto.stock} unidad(es)`).join('\n')
      : '- Ninguno';
  const listaHtml = (productos) =>
    productos.length
      ? `<ul>${productos.map((producto) => `<li>${escaparHtml(producto.nombre)}: ${producto.stock} unidad(es)</li>`).join('')}</ul>`
      : '<p>Ninguno</p>';

  const resultado = await enviar({
    para,
    asunto: 'Alerta diaria de stock - FerroAdmin',
    texto: [
      `Alerta diaria de inventario (${fecha})`,
      '',
      'Productos con stock bajo (1 a 5 unidades):',
      listaTexto(stockBajo),
      '',
      'Productos agotados (0 unidades):',
      listaTexto(agotados),
    ].join('\n'),
    html: `<h1>Alerta diaria de inventario (${fecha})</h1>
      <h2>Productos con stock bajo (1 a 5 unidades)</h2>${listaHtml(stockBajo)}
      <h2>Productos agotados (0 unidades)</h2>${listaHtml(agotados)}`,
  });

  if (
    !Array.isArray(resultado.accepted) ||
    !Array.isArray(resultado.rejected) ||
    resultado.rejected.length > 0 ||
    resultado.accepted.length !== para.length
  ) {
    throw new Error('No se pudo entregar la alerta a todos los administradores activos.');
  }

  return resultado;
}

// Correo de confirmación que se envía al crear una cuenta (T21).
export async function enviarCorreoBienvenida({ nombre, email }) {
  return enviarCorreo({
    para: email,
    asunto: 'Bienvenido a FerroAdmin',
    texto: `Hola ${nombre}, tu cuenta en FerroAdmin fue creada. Ya puedes iniciar sesión.`,
    html: `<p>Hola <strong>${escaparHtml(nombre)}</strong>,</p>
           <p>Tu cuenta en <strong>FerroAdmin</strong> fue creada correctamente. Ya puedes iniciar sesión.</p>`,
  });
}

const DIRECCION_LOCAL = 'http://localhost:5173';
const esDireccionLocal = (url) => /^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/i.test(url);

// Dirección pública de la aplicación, para los enlaces de los correos.
// Funciona sin configurar nada, en local y en Vercel:
//   - En tu computador: FRONTEND_URL si existe; si no, http://localhost:5173.
//   - En Vercel (que define VERCEL): FRONTEND_URL solo si NO es de localhost (por ejemplo un
//     dominio propio); si no, el dominio del proyecto, que Vercel crea solo.
// No se arma con la cabecera Host de la petición: un atacante podría falsificarla y hacer
// que el correo de otra persona traiga un enlace a su propio sitio.
// Se devuelve sin "/" al final.
export function direccionDelFrontend() {
  const definida = process.env.FRONTEND_URL?.trim() || '';
  let base;

  if (process.env.VERCEL) {
    const dominio = process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL;
    base = definida && !esDireccionLocal(definida) ? definida : dominio ? `https://${dominio.trim()}` : definida;
  } else {
    base = definida;
  }

  return (base || DIRECCION_LOCAL).replace(/\/+$/, '');
}

// Correo con el enlace para crear una clave nueva (T21). El enlace vence en 30 minutos.
export async function enviarCorreoRecuperacion({ nombre, email, token }) {
  const enlace = `${direccionDelFrontend()}/#/restablecer?token=${token}`;
  return enviarCorreo({
    para: email,
    asunto: 'Recupera tu clave de FerroAdmin',
    texto: `Hola ${nombre}, usa este enlace para crear una clave nueva (vence en 30 minutos): ${enlace}\nSi no lo pediste tú, ignora este correo.`,
    html: `<p>Hola <strong>${escaparHtml(nombre)}</strong>,</p>
           <p>Para crear una clave nueva haz clic aquí (el enlace vence en 30 minutos):</p>
           <p><a href="${enlace}">Crear clave nueva</a></p>
           <p>Si no lo pediste tú, ignora este correo.</p>`,
  });
}

export { nodemailer };

// Aviso a los administradores cuando alguien pide ser Administrador (T30).
export async function enviarSolicitudAdministrador({ para, nombre, email }) {
  const enlace = `${direccionDelFrontend()}/#/gestion`;
  return enviarCorreo({
    para,
    asunto: 'Nueva solicitud de Administrador - FerroAdmin',
    texto: `${nombre} (${email}) pidió ser Administrador. Revisa la solicitud en Gestión: ${enlace}`,
    html: `<p><strong>${escaparHtml(nombre)}</strong> (${escaparHtml(email)}) pidió ser Administrador.</p>
           <p>Mientras no la apruebes, trabaja con los permisos de Empleado.</p>
           <p><a href="${enlace}">Revisar la solicitud en Gestión</a></p>`,
  });
}

// Datos de la ferretería para los correos (§11.1). Los entrega el cliente; mientras no
// estén en el .env, salen vacíos y el correo usa solo el nombre «FerroAdmin».
const datosNegocio = () => ({
  nombre: process.env.NEGOCIO_NOMBRE ?? '',
  nit: process.env.NEGOCIO_NIT ?? '',
  direccion: process.env.NEGOCIO_DIRECCION ?? '',
  telefono: process.env.NEGOCIO_TELEFONO ?? '',
});

// Pedido al proveedor (T50, §5.12). Lleva productos y cantidades, pero NUNCA precios de compra.
export async function enviarPedidoProveedor({ pedido, negocio = datosNegocio() }, enviar = enviarCorreo) {
  const nombreNegocio = negocio.nombre || 'FerroAdmin';
  const contacto = [
    negocio.nit && `NIT ${negocio.nit}`,
    negocio.direccion,
    negocio.telefono && `Tel. ${negocio.telefono}`,
  ].filter(Boolean);

  const texto = [
    `Hola ${pedido.proveedor.nombre},`,
    '',
    `${nombreNegocio} te envía el pedido ${pedido.numero}:`,
    '',
    ...pedido.lineas.map((linea) => `- ${linea.nombre}: ${linea.cantidad} unidad(es)`),
    ...(pedido.notas ? ['', `Notas: ${pedido.notas}`] : []),
    ...(contacto.length ? ['', ...contacto] : []),
  ].join('\n');

  const filas = pedido.lineas
    .map((linea) => `<tr><td>${escaparHtml(linea.nombre)}</td><td style="text-align:right">${linea.cantidad}</td></tr>`)
    .join('');
  const html = `<p>Hola <strong>${escaparHtml(pedido.proveedor.nombre)}</strong>,</p>
    <p><strong>${escaparHtml(nombreNegocio)}</strong> te envía el pedido <strong>${escaparHtml(pedido.numero)}</strong>:</p>
    <table cellpadding="6" style="border-collapse:collapse">
      <thead><tr><th style="text-align:left">Producto</th><th>Cantidad</th></tr></thead>
      <tbody>${filas}</tbody>
    </table>
    ${pedido.notas ? `<p><strong>Notas:</strong> ${escaparHtml(pedido.notas)}</p>` : ''}
    ${contacto.length ? `<p>${contacto.map(escaparHtml).join('<br>')}</p>` : ''}`;

  const resultado = await enviar({
    para: pedido.proveedor.correo,
    asunto: `Pedido ${pedido.numero} - ${nombreNegocio}`,
    texto,
    html,
  });

  // Si el servidor de correo rechazó la dirección, el pedido NO se considera enviado.
  if (Array.isArray(resultado?.rejected) && resultado.rejected.length > 0) {
    throw new Error('El servidor de correo rechazó la dirección del proveedor.');
  }
  return resultado;
}
