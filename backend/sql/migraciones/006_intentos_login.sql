-- Migracion 006 (T64): limite de intentos de login.
-- Cada contrasena incorrecta guarda una fila; el servicio cuenta las de los ultimos minutos.
-- Se guarda en la base y no en memoria porque en Vercel cada peticion puede atenderla
-- una copia distinta de la funcion (CONTRATO_API.md 11.1).
-- Se puede correr varias veces sin borrar datos (IF NOT EXISTS).
-- Desde backend/:  psql -U postgres -d ferroadmin -f sql/migraciones/006_intentos_login.sql
CREATE TABLE IF NOT EXISTS intentos_login (
    id BIGSERIAL PRIMARY KEY,
    clave TEXT NOT NULL,
    creado_en TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_intentos_login_clave ON intentos_login (clave, creado_en);