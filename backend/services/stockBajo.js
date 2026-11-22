import cron from 'node-cron';
import { pool } from '../config/db.js';
import { enviarAlertaStock } from './correo.js';

const EXPRESION = '0 7 * * *';
const ZONA_HORARIA = 'America/Bogota';

export const validarStockBajo = async (enviarAlerta = enviarAlertaStock) => {
  const { rows } = await pool.query(
    `SELECT id, nombre, stock
     FROM productos
     WHERE stock BETWEEN 0 AND 5
     ORDER BY stock ASC, lower(nombre) ASC`
  );
  const stockBajo = rows.filter((producto) => producto.stock > 0);
  const agotados = rows.filter((producto) => producto.stock === 0);
  const fecha = new Intl.DateTimeFormat('es-CO', {
    dateStyle: 'short',
    timeStyle: 'short',
    timeZone: ZONA_HORARIA,
  }).format(new Date());

  if (rows.length === 0) {
    console.info(`[Stock bajo] ${fecha}: no hay productos faltantes.`);
    return { stockBajo: 0, agotados: 0, correoEnviado: false };
  }

  console.warn(
    `[Stock bajo] ${fecha}: ${stockBajo.length} producto(s) con stock bajo y ${agotados.length} agotado(s).`
  );
  for (const producto of [...stockBajo, ...agotados]) {
    console.warn(`[Stock bajo] ID ${producto.id} | ${producto.nombre} | ${producto.stock} unidad(es)`);
  }

  let correoEnviado = false;
  if (process.env.ENVIAR_ALERTAS_STOCK === 'true') {
    const { rows: administradores } = await pool.query(
      `SELECT email
       FROM usuarios
       WHERE rol = 'administrador' AND activo = TRUE
       ORDER BY id ASC`
    );
    const destinatarios = administradores.map((administrador) => administrador.email);

    if (destinatarios.length === 0) {
      throw new Error('No hay administradores activos para enviar la alerta de stock.');
    }

    await enviarAlerta({ para: destinatarios, stockBajo, agotados });
    correoEnviado = true;
    console.info(`[Stock bajo] Alerta enviada a ${destinatarios.length} administrador(es).`);
  }

  return {
    stockBajo: stockBajo.length,
    agotados: agotados.length,
    correoEnviado,
  };
};

export const programarValidacionStockBajo = () => {
  const tarea = cron.schedule(
    EXPRESION,
    async () => {
      try {
        await validarStockBajo();
      } catch (error) {
        console.error(`[Stock bajo] Falló la validación programada: ${error.message}`);
      }
    },
    { timezone: ZONA_HORARIA }
  );

  console.info(
    '[Stock bajo] Validación programada diariamente a las 07:00 (America/Bogota).'
  );
  return tarea;
};
