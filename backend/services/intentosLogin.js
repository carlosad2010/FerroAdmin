import { pool } from '../config/db.js';

// Limite de intentos de login (T64). Se guarda en la tabla intentos_login y no en memoria,
// por la misma razon que el CAPTCHA: en Vercel cada peticion puede atenderla otra copia.
const MAX_INTENTOS = 5;
const VENTANA_MINUTOS = 15;

// La clave junta correo e IP: asi alguien de otra red no puede bloquear la cuenta de otra persona.
const aClave = (email, ip) => `${String(email).trim().toLowerCase()}|${ip || 'desconocida'}`;

// Devuelve 0 si puede intentar; si no, los segundos que faltan para que se libere.
export async function segundosDeBloqueo(email, ip) {
  const { rows } = await pool.query(
    `SELECT COUNT(*)::int AS total,
            CEIL(EXTRACT(EPOCH FROM (MIN(creado_en) + ($2 || ' minutes')::interval - now())))::int AS espera
     FROM intentos_login
     WHERE clave = $1 AND creado_en > now() - ($2 || ' minutes')::interval`,
    [aClave(email, ip), String(VENTANA_MINUTOS)]
  );
  const { total, espera } = rows[0];
  return total >= MAX_INTENTOS ? Math.max(espera, 1) : 0;
}

// Se llama con cada contrasena incorrecta.
export async function registrarFallo(email, ip) {
  // De paso se limpian los fallos viejos para que la tabla no crezca.
  await pool.query(
    `DELETE FROM intentos_login WHERE creado_en <= now() - ($1 || ' minutes')::interval`,
    [String(VENTANA_MINUTOS)]
  );
  await pool.query('INSERT INTO intentos_login (clave) VALUES ($1)', [aClave(email, ip)]);
}

// Se llama cuando el login sale bien: empieza de cero.
export async function limpiarFallos(email, ip) {
  await pool.query('DELETE FROM intentos_login WHERE clave = $1', [aClave(email, ip)]);
}