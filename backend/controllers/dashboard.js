import { obtenerResumen, obtenerReporteVentas } from '../services/dashboard.js';
import { ErrorApi } from '../services/productos.js';

const ENTERO_MAX = 2147483647;

export const resumenDashboard = async (req, res, next) => {
  try {
    const data = await obtenerResumen();
    return res.status(200).json({ data });
  } catch (error) {
    return next(error);
  }
};

// ---------- Reporte de ventas y ranking (T60, contrato §5.14) ----------

const esFecha = (texto) => {
  if (typeof texto !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(texto)) return false;
  const fecha = new Date(`${texto}T00:00:00Z`);
  return !Number.isNaN(fecha.getTime()) && fecha.toISOString().slice(0, 10) === texto;
};

const enteroPositivo = (texto) => {
  if (typeof texto !== 'string' || !/^[1-9]\d*$/.test(texto)) return null;
  const numero = Number(texto);
  return numero <= ENTERO_MAX ? numero : null;
};

const tienePermiso = (req, permiso) =>
  Array.isArray(req.usuario?.permisos) && req.usuario.permisos.includes(permiso);

/** Hoy en Colombia, AAAA-MM-DD (el servidor de Vercel corre en UTC). */
export const hoyEnColombia = (ahora = new Date()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(ahora);

/**
 * Lee desde, hasta y usuarioId de la consulta.
 * Por defecto: este mes hasta hoy. Si solo llega `hasta`, desde es el primer día
 * de ese mes; si solo llega `desde`, hasta es hoy.
 * Sin ventas:ver_todas (el empleado) el servidor ignora usuarioId y usa el suyo.
 */
const leerFiltrosReporte = (req) => {
  const { desde, hasta, usuarioId } = req.query;
  const detalles = [];

  for (const [campo, valor] of [['desde', desde], ['hasta', hasta]]) {
    if (valor !== undefined && !esFecha(valor)) detalles.push({ campo, mensaje: 'Debe ser una fecha AAAA-MM-DD' });
  }

  const verTodas = tienePermiso(req, 'ventas:ver_todas');
  let vendedor = verTodas ? null : req.usuario.id;
  if (verTodas && usuarioId !== undefined) {
    vendedor = enteroPositivo(usuarioId);
    if (vendedor === null) detalles.push({ campo: 'usuarioId', mensaje: 'Debe ser un número entero positivo' });
  }

  if (detalles.length > 0) throw new ErrorApi(400, 'VALIDACION', 'Hay campos con errores', detalles);

  const fin = hasta ?? hoyEnColombia();
  const inicio = desde ?? `${fin.slice(0, 7)}-01`;
  if (inicio > fin) {
    throw new ErrorApi(400, 'VALIDACION', 'Hay campos con errores', [
      { campo: hasta === undefined ? 'desde' : 'hasta', mensaje: hasta === undefined ? 'No puede ser posterior a hoy' : 'No puede ser anterior a desde' },
    ]);
  }

  return { desde: inicio, hasta: fin, usuarioId: vendedor };
};

// GET /api/dashboard/ventas
export const reporteVentas = async (req, res, next) => {
  try {
    const data = await obtenerReporteVentas(leerFiltrosReporte(req));
    return res.status(200).json({ data });
  } catch (error) {
    if (!(error instanceof ErrorApi)) return next(error);
    const cuerpo = { codigo: error.codigo, mensaje: error.message };
    if (error.detalles) cuerpo.detalles = error.detalles;
    return res.status(error.status).json({ error: cuerpo });
  }
};
